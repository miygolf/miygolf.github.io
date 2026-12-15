"use server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { academyName } from "@/lib/academy";
import { requireAccess } from "@/lib/auth/access";
import { BRAND } from "@/lib/brand";
import { friendlyError } from "@/lib/errors";
import { AI_MODEL, aiConfigured, DRAFT_LANGS, draftSwingFeedback, type SwingDraft } from "@/lib/ai/swing";
import { createClient } from "@/lib/supabase/server";

export type AiDraftResult =
  | { ok: true; draft: SwingDraft; used: number; limit: number }
  | { ok: false; error: string };

const input = z.object({
  video_id: z.guid(),
  lang: z.enum(Object.keys(DRAFT_LANGS) as [keyof typeof DRAFT_LANGS, ...(keyof typeof DRAFT_LANGS)[]]),
  focus: z.string().trim().max(300, "Keep the focus note under 300 characters").nullable(),
  frames: z
    .array(
      z.object({
        // A JPEG from the coach's browser, base64 without the data: prefix.
        data: z.string().min(1000).max(400_000).regex(/^[A-Za-z0-9+/]+=*$/),
        at: z.number().min(0).max(3600),
      }),
    )
    .min(4, "Not enough frames from the video")
    .max(12, "Too many frames"),
});

/** Asks Claude for a draft of the coach's feedback on one swing video. Nothing is saved to the video. */
export async function aiSwingDraftAction(raw: unknown): Promise<AiDraftResult> {
  await requireAccess();
  if (!aiConfigured()) return { ok: false, error: "AI drafts are not set up on the server yet (ANTHROPIC_API_KEY, see DEPLOYMENT.md)." };
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "The request is not valid." };
  const { video_id, lang, focus, frames } = p.data;
  for (const f of frames) {
    if (!f.data.startsWith("/9j/")) return { ok: false, error: "The frames must be JPEG images." };
  }

  const supabase = await createClient();
  // Counts against this month's limit and checks the caller coaches this student.
  const { data: reserved, error: reserveError } = await supabase.rpc("ai_draft_reserve", { p_video_id: video_id });
  if (reserveError) return { ok: false, error: friendlyError(reserveError) };
  const { id: draftId, used, limit } = reserved as { id: string; used: number; limit: number };

  const finish = (ok: boolean, extra: Record<string, unknown>) =>
    supabase.rpc("ai_draft_finish", { p_id: draftId, p_ok: ok, p_model: AI_MODEL, p_input_tokens: 0, p_output_tokens: 0, ...extra });

  try {
    const { data: video } = await supabase
      .from("swing_videos")
      .select("camera_angle, club, student:students(is_junior, experience_level, handicap)")
      .eq("id", video_id)
      .maybeSingle();
    const student = (video?.student ?? null) as unknown as { is_junior: boolean; experience_level: string; handicap: number | null } | null;
    const { data: drills } = await supabase
      .from("drills")
      .select("title, category")
      .eq("is_active", true)
      .eq("is_library", true)
      .order("title")
      .limit(80);

    const result = await draftSwingFeedback(frames, {
      academy: await academyName(),
      journey: BRAND.journey,
      lang,
      camera: video?.camera_angle ?? null,
      club: video?.club ?? null,
      level: student?.experience_level ?? null,
      junior: student?.is_junior ?? false,
      handicap: student?.handicap ?? null,
      focus: focus || null,
      drills: (drills ?? []) as { title: string; category: string }[],
    });
    await finish(true, {
      p_model: result.model,
      p_input_tokens: result.inputTokens,
      p_output_tokens: result.outputTokens,
      p_draft: result.draft,
    });
    return { ok: true, draft: result.draft, used, limit };
  } catch (e) {
    console.error("AI swing draft failed", e instanceof Error ? e.message : e);
    const message = aiErrorMessage(e);
    await finish(false, { p_error: message });
    return { ok: false, error: message };
  }
}

function aiErrorMessage(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "The AI key on the server is not valid (ANTHROPIC_API_KEY).";
  if (e instanceof Anthropic.PermissionDeniedError) return "The AI account cannot use this model. Check the Anthropic Console.";
  if (e instanceof Anthropic.RateLimitError) return "The AI is busy. Please try again in a minute.";
  if (e instanceof Anthropic.BadRequestError) return "The AI could not read these frames. Please try again.";
  if (e instanceof Anthropic.APIConnectionTimeoutError) return "The AI took too long. Please try again.";
  if (e instanceof Anthropic.APIError) return "The AI service had a problem. Please try again.";
  if (e instanceof Error) return e.message;
  return "Something went wrong. Please try again.";
}

/** This month's AI drafts for the button: { used, limit }, or null when AI is not set up. */
export async function aiDraftUsage(): Promise<{ used: number; limit: number } | null> {
  if (!aiConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ai_draft_usage");
  if (error || !data) return null;
  return data as { used: number; limit: number };
}
