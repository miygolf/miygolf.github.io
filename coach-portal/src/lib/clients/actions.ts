"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AVATAR_MAX_BYTES, detectAvatarType } from "@/lib/avatar";
import { allow } from "@/lib/auth/rate-limit";
import { fieldErrorsFrom, type ActionResult } from "@/lib/auth/schemas";
import { requireActiveClient, requireCoach } from "@/lib/auth/session";
import { SITE_URL } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createClientSchema, noteSchema, profileSchema, type CreateClientInput, type ProfileInput } from "./schemas";

const GENERIC_ERROR = "Something went wrong. Please try again.";
const FAIL: ActionResult = { ok: false, error: GENERIC_ERROR };
const log = (where: string, e: { code?: string; status?: number } | null) => console.error(`[clients] ${where} failed`, { code: e?.code, status: e?.status });

function toRow(p: z.output<typeof profileSchema>) {
  return { full_name: p.fullName, phone: p.phone, experience_level: p.experienceLevel, handicap: p.handicap, goals: p.goals };
}

/** Coach edits any client's profile. */
export async function updateClientProfile(clientId: string, input: ProfileInput): Promise<ActionResult> {
  await requireCoach();
  if (!z.uuid().safeParse(clientId).success) return FAIL;
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update(toRow(parsed.data)).eq("id", clientId).eq("role", "client").select("id");
  if (error) { log("update-client", error); return FAIL; }
  if (!data?.length) return { ok: false, error: "Client not found." };
  revalidatePath(`/coach/clients/${clientId}`);
  revalidatePath("/coach/clients");
  return { ok: true, message: "Client updated." };
}

/** A client edits their own profile (RLS + column privileges allow only these fields). */
export async function updateMyProfile(input: ProfileInput): Promise<ActionResult> {
  const me = await requireActiveClient();
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update(toRow(parsed.data)).eq("id", me.id).select("id");
  if (error) { log("update-me", error); return FAIL; }
  if (!data?.length) return FAIL;
  revalidatePath("/app/profile");
  revalidatePath("/app/dashboard");
  return { ok: true, message: "Profile saved." };
}

/** Profile image: validated by size and real file bytes, stored privately under <id>/. */
export async function uploadAvatar(formData: FormData): Promise<ActionResult> {
  const me = await requireActiveClient();
  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a photo first." };
  if (file.size > AVATAR_MAX_BYTES) return { ok: false, error: "That photo is over 2 MB. Choose a smaller one." };
  if (!(await allow({ action: "avatar", limit: 20, windowSeconds: 3600, subject: me.id }))) return { ok: false, error: "Too many uploads. Please try again later." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectAvatarType(bytes);
  if (!type) return { ok: false, error: "Please upload a JPEG, PNG or WebP photo." };

  const supabase = await createClient();
  const { data: before } = await supabase.from("profiles").select("avatar_path").eq("id", me.id).maybeSingle();
  const path = `${me.id}/avatar-${Date.now()}.${type.ext}`;
  const { error: upErr } = await supabase.storage.from("avatars").upload(path, bytes, { contentType: type.mime, upsert: false });
  if (upErr) { log("avatar-upload", upErr as never); return { ok: false, error: "Could not upload your photo. Please try again." }; }
  const { error: dbErr } = await supabase.from("profiles").update({ avatar_path: path }).eq("id", me.id);
  if (dbErr) {
    log("avatar-save", dbErr);
    await supabase.storage.from("avatars").remove([path]);
    return FAIL;
  }
  if (before?.avatar_path) await supabase.storage.from("avatars").remove([before.avatar_path]); // tidy up the old one
  revalidatePath("/app", "layout");
  return { ok: true, message: "Photo updated." };
}

export async function removeAvatar(): Promise<ActionResult> {
  const me = await requireActiveClient();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("avatar_path").eq("id", me.id).maybeSingle();
  const { error } = await supabase.from("profiles").update({ avatar_path: null }).eq("id", me.id);
  if (error) { log("avatar-remove", error); return FAIL; }
  if (data?.avatar_path) await supabase.storage.from("avatars").remove([data.avatar_path]);
  revalidatePath("/app", "layout");
  return { ok: true, message: "Photo removed." };
}

/** Private coach notes about a client: never readable by the client (separate table, coach-only RLS). */
export async function addCoachNote(input: z.input<typeof noteSchema>): Promise<ActionResult> {
  const me = await requireCoach();
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid note.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("client_coach_notes").insert({ client_id: parsed.data.clientId, note: parsed.data.note, created_by: me.id });
  if (error) { log("add-note", error); return FAIL; }
  revalidatePath(`/coach/clients/${parsed.data.clientId}`);
  return { ok: true, message: "Note saved." };
}

export async function deleteCoachNote(noteId: string, clientId: string): Promise<ActionResult> {
  await requireCoach();
  if (!z.uuid().safeParse(noteId).success || !z.uuid().safeParse(clientId).success) return FAIL;
  const supabase = await createClient();
  const { error } = await supabase.from("client_coach_notes").delete().eq("id", noteId).eq("client_id", clientId);
  if (error) { log("delete-note", error); return FAIL; }
  revalidatePath(`/coach/clients/${clientId}`);
  return { ok: true, message: "Note deleted." };
}

/**
 * Coach creates a client account. Uses the service-role key AFTER the coach check; the new
 * account is approved immediately and the action is written to the audit log.
 */
export async function createClientAccount(input: CreateClientInput): Promise<ActionResult<{ id: string }>> {
  const me = await requireCoach();
  const parsed = createClientSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const v = parsed.data;
  if (!(await allow({ action: "create-client", limit: 30, windowSeconds: 3600, subject: me.id }))) return { ok: false, error: "Too many accounts created. Please wait a while." };

  const admin = createAdminClient();
  if (!admin) return { ok: false, error: "Creating accounts needs SUPABASE_SECRET_KEY to be set on the server." };

  const meta = { full_name: v.fullName, phone: v.phone };
  const res =
    v.method === "invite"
      ? await admin.auth.admin.inviteUserByEmail(v.email, { data: meta, redirectTo: `${SITE_URL}/auth/confirm` })
      : await admin.auth.admin.createUser({ email: v.email, password: v.password, email_confirm: true, user_metadata: meta });
  if (res.error || !res.data.user) {
    log("create-client", res.error);
    if (res.error?.code === "email_exists" || res.error?.status === 422) return { ok: false, error: "An account with this email already exists.", fieldErrors: { email: "Already registered" } };
    return { ok: false, error: v.method === "invite" ? "The invite could not be sent. Check your email settings, or create the account with a password instead." : GENERIC_ERROR };
  }
  const id = res.data.user.id;

  // The sign-up trigger made a pending profile; the coach's own creation approves it at once.
  const { error: upErr } = await admin
    .from("profiles")
    .update({ status: "active", approved_at: new Date().toISOString(), approved_by: me.id, status_changed_at: new Date().toISOString(), experience_level: v.experienceLevel })
    .eq("id", id)
    .eq("role", "client");
  if (upErr) { log("create-client-approve", upErr); return { ok: false, error: "The account was created but could not be approved. Approve it from the dashboard." }; }

  await admin.from("activity_logs").insert({ actor_id: me.id, action: "client.created_by_coach", entity_type: "profile", entity_id: id, metadata: { method: v.method } });
  revalidatePath("/coach/clients");
  revalidatePath("/coach/dashboard");
  return { ok: true, data: { id }, message: v.method === "invite" ? "Invitation sent." : "Account created." };
}
