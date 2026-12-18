"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { allow } from "@/lib/auth/rate-limit";
import { fieldErrorsFrom, type ActionResult } from "@/lib/auth/schemas";
import { requireActiveClient, requireCoach } from "@/lib/auth/session";
import { run } from "@/lib/bookings/rpc";
import { claimedType, detectMediaType, isStoredName } from "@/lib/lessons/media";
import { createClient } from "@/lib/supabase/server";
import {
  activeSchema, assignDrillSchema, completeDrillSchema, drillSchema, idSchema, prepareDrillVideoSchema, registerDrillVideoSchema, DRILL_VIDEO_MAX_BYTES,
  type AssignDrillInput, type DrillInput,
} from "./schemas";

const BUCKET = "drill-media";
const FAIL: ActionResult<never> = { ok: false, error: "Something went wrong. Please try again." };
const invalid = (e: z.ZodError): ActionResult<never> => ({ ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(e) });
const log = (where: string, e: { code?: string } | null) => console.error(`[drills] ${where} failed`, { code: e?.code });
function refresh() {
  for (const p of ["/coach/drills", "/coach/clients", "/coach/dashboard", "/app/practice", "/app/dashboard"]) revalidatePath(p);
  revalidatePath("/coach/drills/[id]", "page"); revalidatePath("/coach/clients/[id]", "page"); revalidatePath("/app/practice/[id]", "page");
}

// ------------------------------------------------------------------ library (coach)
export async function saveDrill(drillId: string | null, input: DrillInput): Promise<ActionResult<{ id: string }>> {
  const me = await requireCoach();
  const p = drillSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  if (drillId !== null && !z.uuid().safeParse(drillId).success) return FAIL;
  const supabase = await createClient();
  const row = { title: p.data.title, description: p.data.description, instructions: p.data.instructions, repetitions: p.data.repetitions, duration_minutes: p.data.durationMinutes };
  if (drillId) {
    const { data, error } = await supabase.from("drills").update(row).eq("id", drillId).select("id");
    if (error) { log("update", error); return FAIL; }
    if (!data?.length) return { ok: false, error: "Drill not found." };
    refresh();
    return { ok: true, data: { id: drillId }, message: "Drill saved." };
  }
  const { data, error } = await supabase.from("drills").insert({ ...row, created_by: me.id }).select("id").single();
  if (error || !data) { log("insert", error); return FAIL; }
  refresh();
  return { ok: true, data: { id: (data as { id: string }).id }, message: "Drill created." };
}

/** Archiving hides a drill from the "assign" lists but keeps what clients already have. */
export async function setDrillActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  await requireCoach();
  const p = activeSchema.safeParse(input);
  if (!p.success) return FAIL;
  const supabase = await createClient();
  const { data, error } = await supabase.from("drills").update({ active: p.data.active }).eq("id", p.data.id).select("id");
  if (error) { log("archive", error); return FAIL; }
  if (!data?.length) return { ok: false, error: "Drill not found." };
  refresh();
  return { ok: true, message: p.data.active ? "Drill restored." : "Drill archived." };
}

export async function deleteDrill(input: { id: string }): Promise<ActionResult> {
  await requireCoach();
  const p = idSchema.safeParse(input);
  if (!p.success) return FAIL;
  const supabase = await createClient();
  const { data: d } = await supabase.from("drills").select("id, video_path").eq("id", p.data.id).maybeSingle();
  const drill = d as { id: string; video_path: string | null } | null;
  if (!drill) return { ok: false, error: "Drill not found." };
  const { error } = await supabase.from("drills").delete().eq("id", drill.id);
  if (error) {
    if (error.code === "23503") return { ok: false, error: "This drill has been assigned to clients, so it is kept for their history. Archive it instead." };
    log("delete", error); return FAIL;
  }
  if (drill.video_path) await supabase.storage.from(BUCKET).remove([drill.video_path]);
  refresh();
  return { ok: true, message: "Drill deleted." };
}

// ------------------------------------------------------------------ demo video (coach)
export async function prepareDrillVideo(input: { drillId: string; mime: string; size: number }): Promise<ActionResult<{ signedUrl: string; fileName: string }>> {
  const me = await requireCoach();
  const p = prepareDrillVideoSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "That file cannot be uploaded." };
  if (!(await allow({ action: "drill-upload", limit: 30, windowSeconds: 3600, subject: me.id }))) return { ok: false, error: "Too many uploads. Please try again later." };
  const type = claimedType(p.data.mime);
  if (!type || type.kind !== "video") return { ok: false, error: "Use an MP4, MOV or WebM video." };
  const supabase = await createClient();
  const { data: drill } = await supabase.from("drills").select("id").eq("id", p.data.drillId).maybeSingle();
  if (!drill) return { ok: false, error: "Drill not found." };
  const fileName = `${randomUUID()}.${type.ext}`;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(`${p.data.drillId}/${fileName}`);
  if (error || !data) { log("sign-upload", error as never); return { ok: false, error: "Could not start the upload. Please try again." }; }
  return { ok: true, data: { signedUrl: data.signedUrl, fileName } };
}

export async function registerDrillVideo(input: { drillId: string; fileName: string }): Promise<ActionResult> {
  await requireCoach();
  const p = registerDrillVideoSchema.safeParse(input);
  if (!p.success || !isStoredName(p.data.fileName)) return FAIL;
  const supabase = await createClient();
  const { data: d } = await supabase.from("drills").select("id, video_path").eq("id", p.data.drillId).maybeSingle();
  const drill = d as { id: string; video_path: string | null } | null;
  if (!drill) return { ok: false, error: "Drill not found." };
  const folder = p.data.drillId;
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
  if (!type || type.kind !== "video") return await discard("That file is not a supported video (MP4, MOV or WebM).");
  if (size <= 0 || size > DRILL_VIDEO_MAX_BYTES) return await discard("Demo videos can be up to 200 MB.");

  const { error } = await supabase.from("drills").update({ video_path: path }).eq("id", drill.id);
  if (error) { log("register", error); return await discard("Could not save the upload. Please try again."); }
  if (drill.video_path && drill.video_path !== path) await supabase.storage.from(BUCKET).remove([drill.video_path]);
  refresh();
  return { ok: true, message: "Demo video added." };
}

export async function removeDrillVideo(input: { id: string }): Promise<ActionResult> {
  await requireCoach();
  const p = idSchema.safeParse(input);
  if (!p.success) return FAIL;
  const supabase = await createClient();
  const { data: d } = await supabase.from("drills").select("id, video_path").eq("id", p.data.id).maybeSingle();
  const drill = d as { id: string; video_path: string | null } | null;
  if (!drill) return { ok: false, error: "Drill not found." };
  const { error } = await supabase.from("drills").update({ video_path: null }).eq("id", drill.id);
  if (error) { log("remove-video", error); return FAIL; }
  if (drill.video_path) await supabase.storage.from(BUCKET).remove([drill.video_path]);
  refresh();
  return { ok: true, message: "Demo video removed." };
}

// ------------------------------------------------------------------ assignments (coach)
export async function assignDrill(input: AssignDrillInput): Promise<ActionResult> {
  const me = await requireCoach();
  const p = assignDrillSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const [{ data: client }, { data: drill }, { data: open }] = await Promise.all([
    supabase.from("profiles").select("id").eq("id", p.data.clientId).eq("role", "client").eq("status", "active").maybeSingle(),
    supabase.from("drills").select("id, active").eq("id", p.data.drillId).maybeSingle(),
    supabase.from("client_drills").select("id").eq("client_id", p.data.clientId).eq("drill_id", p.data.drillId).eq("status", "assigned").limit(1),
  ]);
  if (!client) return { ok: false, error: "Choose an active client.", fieldErrors: { clientId: "Choose an active client" } };
  if (!drill || !(drill as { active: boolean }).active) return { ok: false, error: "Choose a drill from the library.", fieldErrors: { drillId: "Choose a drill" } };
  if (open?.length) return { ok: false, error: "This client already has that drill to do." };
  const { error } = await supabase.from("client_drills").insert({ client_id: p.data.clientId, drill_id: p.data.drillId, due_date: p.data.dueDate, coach_note: p.data.coachNote, assigned_by: me.id });
  if (error) { log("assign", error); return FAIL; }
  refresh();
  return { ok: true, message: "Drill assigned. The client has been notified." };
}

/** Only a drill the client has not completed can be taken back (completed ones are history). */
export async function removeAssignment(input: { id: string }): Promise<ActionResult> {
  await requireCoach();
  const p = idSchema.safeParse(input);
  if (!p.success) return FAIL;
  const supabase = await createClient();
  const { data, error } = await supabase.from("client_drills").delete().eq("id", p.data.id).eq("status", "assigned").select("id");
  if (error) { log("unassign", error); return FAIL; }
  if (!data?.length) return { ok: false, error: "That assignment was not found, or the client has already completed it." };
  refresh();
  return { ok: true, message: "Assignment removed." };
}

// ------------------------------------------------------------------ client
export async function completeDrill(input: { id: string; feedback?: string }): Promise<ActionResult> {
  await requireActiveClient();
  const p = completeDrillSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const r = await run("complete-drill", supabase.rpc("complete_drill", { p_client_drill: p.data.id, p_feedback: p.data.feedback }), "Nice work! Marked as done.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}
