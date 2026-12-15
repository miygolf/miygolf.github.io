import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

/**
 * AI swing drafts: still frames of a swing video go to Claude, which writes a
 * draft of the coach's feedback. The coach reads and edits it before anything
 * reaches the student. Only the server holds the key (ANTHROPIC_API_KEY).
 */
export const AI_MODEL = "claude-opus-5-5";

export function aiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

export const DRAFT_LANGS = { en: "English", ms: "Bahasa Melayu", zh: "Simplified Chinese" } as const;
export type DraftLang = keyof typeof DRAFT_LANGS;

const PHASES = ["address", "takeaway", "top", "downswing", "impact", "finish"] as const;

export const SwingDraftSchema = z.object({
  is_golf_swing: z.boolean().describe("False when the frames do not show a golf swing clearly enough to coach."),
  view: z.enum(["face_on", "down_the_line", "other", "unclear"]),
  phases: z
    .array(z.object({ phase: z.enum(PHASES), note: z.string() }))
    .describe("What is seen at each phase that the frames show. Leave out phases the frames do not show."),
  priority: z.string().describe("The one most important thing to work on, in one sentence."),
  why: z.string().describe("Why it matters for the ball flight or consistency, in one or two sentences."),
  drills: z
    .array(z.object({ name: z.string(), from_library: z.boolean(), how: z.string() }))
    .describe("One to three drills. Prefer drills from the academy library, using their exact names."),
  student_feedback: z.string().describe("Friendly feedback written to the student, in the requested language. At most 120 words."),
  technical_observations: z.string().describe("Concise notes for the coach's record, in the requested language. At most 120 words."),
  confidence: z.enum(["low", "medium", "high"]),
  limits: z.string().describe("What cannot be judged from these frames (camera angle, blur, missing phases)."),
});
export type SwingDraft = z.infer<typeof SwingDraftSchema>;

export type SwingContext = {
  academy: string;
  journey: string;
  lang: DraftLang;
  camera: string | null;
  club: string | null;
  level: string | null;
  junior: boolean;
  handicap: number | null;
  focus: string | null;
  drills: { title: string; category: string }[];
};

const SYSTEM = `You help golf coaches at a golf academy draft feedback on a student's swing video.
You see still frames taken in order from one swing. The coach reads, edits and approves your draft before the student sees anything, so be useful to the coach and honest about uncertainty.

How to coach:
- Pick one priority, the change that would help most. Do not list every fault.
- Describe only what the frames show. Do not invent measurements, angles in degrees, club speed or ball flight.
- Still frames from a phone miss motion between frames. Say so in "limits" when it matters, and lower "confidence".
- Use plain words a club golfer understands in "student_feedback"; keep technical terms for "technical_observations".
- Suggest one to three drills. Prefer drills from the academy's library and use their exact names; set "from_library" false for any other drill.
- Be encouraging and specific: mention one thing the student does well.
- If the frames do not show a golf swing, set "is_golf_swing" false and explain in "limits".
- Write "student_feedback", "technical_observations", "priority", "why", the drill text and "limits" in the requested language.`;

export async function draftSwingFeedback(
  frames: { data: string; at: number }[],
  ctx: SwingContext,
): Promise<{ draft: SwingDraft; model: string; inputTokens: number; outputTokens: number }> {
  const client = new Anthropic({ timeout: 120_000, maxRetries: 1 });
  const library = ctx.drills.length
    ? ctx.drills.map((d) => `- ${d.title} (${d.category})`).join("\n")
    : "(the academy has no drills in its library yet)";
  const about = [
    `Academy: ${ctx.academy} (its coaching journey is the ${ctx.journey}).`,
    `Camera: ${ctx.camera ?? "not given"}. Club: ${ctx.club ?? "not given"}.`,
    `Student: ${ctx.junior ? "junior" : "adult"}, level ${ctx.level ?? "not given"}${ctx.handicap !== null ? `, handicap ${ctx.handicap}` : ""}.`,
    ctx.focus ? `The coach asks you to look especially at: ${ctx.focus}` : null,
    `Write in: ${DRAFT_LANGS[ctx.lang]}.`,
    `Academy drill library:\n${library}`,
    `There are ${frames.length} frames, in time order.`,
  ]
    .filter(Boolean)
    .join("\n");

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  frames.forEach((f, i) => {
    content.push({ type: "text", text: `Frame ${i + 1} (${f.at.toFixed(2)} s)` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: f.data } });
  });
  content.push({ type: "text", text: about });

  const response = await client.beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(SwingDraftSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal") throw new Error("The AI declined to review this video.");
  if (response.stop_reason === "max_tokens") throw new Error("The AI answer was cut off. Please try again.");
  const draft = response.parsed_output;
  if (!draft) throw new Error("The AI answer could not be read. Please try again.");
  return {
    draft: {
      ...draft,
      phases: draft.phases.slice(0, PHASES.length),
      drills: draft.drills.slice(0, 3),
    },
    model: response.model,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  };
}
