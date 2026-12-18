"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { allow } from "@/lib/auth/rate-limit";
import { fieldErrorsFrom, type ActionResult } from "@/lib/auth/schemas";
import { requireCoach } from "@/lib/auth/session";
import { zonedToUtc } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";
import { detectMediaType, claimedType, isStoredName, maxBytesFor } from "./media";
import { deleteMediaSchema, newLessonSchema, prepareUploadSchema, publishSchema, registerMediaSchema, reportSchema, type NewLessonInput, type RegisterMediaInput, type ReportInput } from "./schemas";

const BUCKET = "swing-media";
const FAIL: ActionResult<never> = { ok: false, error: "Something went wrong. Please try again." };
const invalid = (e: z.ZodError): ActionResult<never> => ({ ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(e) });
const log = (where: string, e: { code?: string; message?: string } | null) => console.error(`[lessons] ${where} failed`, { code: e?.code });
function refresh(lessonId?: string) {
  revalidatePath("/coach/lessons"); revalidatePath("/app/lessons"); revalidatePath("/app/dashboard"); revalidatePath("/coach/clients", "layout");
  if (lessonId) { revalidatePath(`/coach/lessons/${lessonId}`); revalidatePath(`/app/lessons/${lessonId}`); }
}

const hasContent = (v: { technicalObservations: string | null; strengths: string | null; improvementAreas: string | null; nextSessionGoals: string | null }) =>
  Boolean(v.technicalObservations || v.strengths || v.improvementAreas || v.nextSessionGoals);

/** Saves the client-visible sections and the coach's private notes (kept in a separate table). */
export async function saveReport(input: ReportInput): Promise<ActionResult> {
  await requireCoach();
  const p = reportSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const { data, error } = await supabase.from("lessons").update({
    technical_observations: p.data.technicalObservations, strengths: p.data.strengths,
    improvement_areas: p.data.improvementAreas, next_session_goals: p.data.nextSessionGoals,
  }).eq("id", p.data.lessonId).select("id");
  if (error) { log("save", error); return FAIL; }
  if (!data?.length) return { ok: false, error: "Lesson not found." };
  const notes = p.data.privateNotes;
  const r = notes
    ? await supabase.from("lesson_private_notes").upsert({ lesson_id: p.data.lessonId, notes })
    : await supabase.from("lesson_private_notes").delete().eq("lesson_id", p.data.lessonId);
  if (r.error) { log("private-notes", r.error); return FAIL; }
  refresh(p.data.lessonId);
  return { ok: true, message: "Report saved." };
}

/** Publish makes the report and its media visible to the client (and notifies them once). */
export async function setPublished(input: { lessonId: string; published: boolean }): Promise<ActionResult> {
  await requireCoach();
  const p = publishSchema.safeParse(input);
  if (!p.success) return FAIL;
  const supabase = await createClient();
  if (p.data.published) {
    const { data } = await supabase.from("lessons").select("technical_observations, strengths, improvement_areas, next_session_goals").eq("id", p.data.lessonId).maybeSingle();
    const row = data as { technical_observations: string | null; strengths: string | null; improvement_areas: string | null; next_session_goals: string | null } | null;
    if (!row) return { ok: false, error: "Lesson not found." };
    if (!hasContent({ technicalObservations: row.technical_observations, strengths: row.strengths, improvementAreas: row.improvement_areas, nextSessionGoals: row.next_session_goals }))
      return { ok: false, error: "Write at least one section of the report (and save it) before publishing." };
  }
  const { data, error } = await supabase.from("lessons").update({ published_at: p.data.published ? new Date().toISOString() : null }).eq("id", p.data.lessonId).select("id");
  if (error) { log("publish", error); return FAIL; }
  if (!data?.length) return { ok: false, error: "Lesson not found." };
  refresh(p.data.lessonId);
  return { ok: true, message: p.data.published ? "Published. The client can now see this report and its media." : "Unpublished. The client can no longer open it." };
}

/** A lesson record without a booking (for example an on-course session). Lessons from bookings are created automatically. */
export async function createLesson(input: NewLessonInput): Promise<ActionResult<{ id: string }>> {
  await requireCoach();
  const p = newLessonSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const { data: c } = await supabase.from("profiles").select("id").eq("id", p.data.clientId).eq("role", "client").maybeSingle();
  if (!c) return { ok: false, error: "Choose a client.", fieldErrors: { clientId: "Choose a client" } };
  const { data, error } = await supabase.from("lessons").insert({
    client_id: p.data.clientId, lesson_at: zonedToUtc(p.data.date, p.data.time).toISOString(), location_id: p.data.locationId, duration_minutes: p.data.durationMinutes,
  }).select("id").single();
  if (error || !data) { log("create", error); return FAIL; }
  refresh();
  return { ok: true, data: { id: (data as { id: string }).id }, message: "Lesson record created." };
}

// ------------------------------------------------------------ media: browser uploads straight to private Storage
/**
 * Step 1: validate the request and hand the browser a one-time signed upload URL for a path WE choose
 * (<client>/<lesson>/<random>.<ext>). Large videos never pass through this server.
 */
export async function prepareUpload(input: { lessonId: string; mime: string; size: number }): Promise<ActionResult<{ signedUrl: string; fileName: string }>> {
  const me = await requireCoach();
  const p = prepareUploadSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "That file cannot be uploaded." };
  if (!(await allow({ action: "media-upload", limit: 60, windowSeconds: 3600, subject: me.id }))) return { ok: false, error: "Too many uploads. Please try again later." };
  const supabase = await createClient();
  const { data: lesson } = await supabase.from("lessons").select("id, client_id").eq("id", p.data.lessonId).maybeSingle();
  if (!lesson) return { ok: false, error: "Lesson not found." };
  const type = claimedType(p.data.mime)!;
  const fileName = `${randomUUID()}.${type.ext}`;
  const path = `${(lesson as { client_id: string }).client_id}/${p.data.lessonId}/${fileName}`;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) { log("sign-upload", error as never); return { ok: false, error: "Could not start the upload. Please try again." }; }
  return { ok: true, data: { signedUrl: data.signedUrl, fileName } };
}

/**
 * Step 2: after the browser finished, check what is REALLY in Storage (size and first bytes), then record it.
 * Anything that is not a supported photo/video is deleted again.
 */
export async function registerMedia(input: RegisterMediaInput): Promise<ActionResult> {
  const me = await requireCoach();
  const p = registerMediaSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  if (!isStoredName(p.data.fileName)) return FAIL;
  const supabase = await createClient();
  const { data: lesson } = await supabase.from("lessons").select("id, client_id").eq("id", p.data.lessonId).maybeSingle();
  if (!lesson) return { ok: false, error: "Lesson not found." };
  const clientId = (lesson as { client_id: string }).client_id;
  const folder = `${clientId}/${p.data.lessonId}`;
  const path = `${folder}/${p.data.fileName}`;
  const discard = async (message: string): Promise<ActionResult> => { await supabase.storage.from(BUCKET).remove([path]); return { ok: false, error: message }; };

  const { data: listed } = await supabase.storage.from(BUCKET).list(folder, { search: p.data.fileName, limit: 5 });
  const obj = listed?.find((o) => o.name === p.data.fileName);
  if (!obj) return { ok: false, error: "The upload did not finish. Please try again." };
  const size = Number((obj.metadata as { size?: number } | null)?.size ?? 0);

  const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60);
  if (!signed) return FAIL;
  const head = await fetch(signed.signedUrl, { headers: { Range: "bytes=0-31" }, cache: "no-store" });
  if (!head.ok) return await discard("We could not check that file. Please try again.");
  const type = detectMediaType(new Uint8Array(await head.arrayBuffer()));
  if (!type) return await discard("That file is not a supported photo or video (MP4, MOV, WebM, JPEG, PNG or WebP).");
  if (size <= 0 || size > maxBytesFor(type.kind)) return await discard(type.kind === "video" ? "Videos can be up to 500 MB." : "Photos can be up to 25 MB.");

  const { error } = await supabase.from("lesson_media").insert({
    lesson_id: p.data.lessonId, client_id: clientId, kind: type.kind, view_label: p.data.view, storage_path: path,
    mime_type: type.mime, size_bytes: size, caption: p.data.caption, uploaded_by: me.id,
  });
  if (error) { log("register", error); return await discard("Could not save the upload. Please try again.") }
  refresh(p.data.lessonId);
  return { ok: true, message: type.kind === "video" ? "Video added." : "Photo added." };
}

export async function deleteMedia(input: { mediaId: string }): Promise<ActionResult> {
  await requireCoach();
  const p = deleteMediaSchema.safeParse(input);
  if (!p.success) return FAIL;
  const supabase = await createClient();
  const { data } = await supabase.from("lesson_media").select("id, lesson_id, storage_path").eq("id", p.data.mediaId).maybeSingle();
  const row = data as { id: string; lesson_id: string; storage_path: string } | null;
  if (!row) return { ok: false, error: "File not found." };
  const { error } = await supabase.from("lesson_media").delete().eq("id", row.id);
  if (error) { log("delete-row", error); return FAIL; }
  const r = await supabase.storage.from(BUCKET).remove([row.storage_path]);
  if (r.error) log("delete-object", r.error as never);
  refresh(row.lesson_id);
  return { ok: true, message: "File deleted." };
}

