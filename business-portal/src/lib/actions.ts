"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getUserId } from "@/lib/auth/session";
import { allow } from "@/lib/auth/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAccess } from "@/lib/auth/session";
import { friendly } from "@/lib/errors";
import { OPS, fieldErrors, type OpName } from "@/lib/ops";
import { SITE_URL } from "@/lib/env";
import type { Result } from "@/lib/result";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The single door for writes: known operation -> validated fields -> database function (which checks permission and rules). */
export async function submit(name: OpName, input: unknown, key: string): Promise<Result> {
  const op = Object.hasOwn(OPS, name) ? OPS[name] : null;
  if (!op || !UUID.test(key)) return { ok: false, error: "This request is not valid. Reload the page." };
  const uid = await getUserId();
  if (!uid) return { ok: false, error: "Your session has ended. Sign in again; what you typed is still here." };
  const access = await getAccess();
  if (!access) return { ok: false, error: "Your access has been switched off. Ask the owner." };
  const parsed = op.schema.safeParse(input);
  if (!parsed.success) {
    const f = fieldErrors(parsed.error);
    return { ok: false, error: Object.values(f)[0] ?? "Check the form.", fieldErrors: f };
  }
  if (!(await allow({ action: "write", limit: 120, windowSeconds: 60, subject: uid }))) return { ok: false, error: "Too many changes in a short time. Wait a minute and try again." };
  const db = await createClient();
  const { data, error } = await db.rpc(op.fn, { p_business: access.businessId, p: parsed.data, ...(op.key ? { p_key: key } : {}) });
  if (error) return { ok: false, error: friendly(error, op.fn) };
  revalidatePath("/", "layout");
  return { ok: true, message: op.ok, data: (data && typeof data === "object" ? data : { id: data }) as Record<string, unknown> };
}

/** Invites a person and returns a link to share (WhatsApp, e-mail). The link lets a NEW person choose their password. */
export async function invite(input: { email: string; full_name: string; role: string }): Promise<Result<{ link: string | null }>> {
  const access = await getAccess();
  if (!access) return { ok: false, error: "Sign in again." };
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!(await allow({ action: "invite", limit: 20, windowSeconds: 3600, subject: access.userId }))) return { ok: false, error: "Too many invitations. Try again later." };
  const db = await createClient();
  const { error } = await db.rpc("invite_member", { p_business: access.businessId, p: { email, full_name: String(input.full_name ?? "").slice(0, 120), role: String(input.role ?? "") } });
  if (error) return { ok: false, error: friendly(error, "invite_member") };
  revalidatePath("/team");
  const admin = createAdminClient();
  if (!admin) return { ok: true, message: "Invitation saved", data: { link: null } };
  // Only for addresses without a login yet: a link is never made for an existing account.
  const { data, error: e } = await admin.auth.admin.generateLink({ type: "invite", email, options: { data: { full_name: input.full_name } } });
  if (e || !data?.properties?.hashed_token) return { ok: true, message: "Invitation saved. This person already has a login: ask them to sign in with it.", data: { link: null } };
  return { ok: true, message: "Invitation ready", data: { link: `${SITE_URL}/auth/confirm?token_hash=${data.properties.hashed_token}&type=invite` } };
}

export async function revokeInvitation(id: string): Promise<Result> {
  const access = await getAccess();
  if (!access || !UUID.test(id)) return { ok: false, error: "Sign in again." };
  const { error } = await (await createClient()).rpc("revoke_invitation", { p_business: access.businessId, p_invitation: id });
  if (error) return { ok: false, error: friendly(error, "revoke_invitation") };
  revalidatePath("/team");
  return { ok: true, message: "Invitation cancelled" };
}

export async function updateProfile(input: { full_name: string; phone: string }): Promise<Result> {
  const name = String(input.full_name ?? "").trim().slice(0, 120);
  if (!(await getUserId())) return { ok: false, error: "Sign in again." };
  if (name.length < 2) return { ok: false, error: "Enter your name.", fieldErrors: { full_name: "Enter your name" } };
  const { error } = await (await createClient()).rpc("update_my_profile", { p: { full_name: name, phone: String(input.phone ?? "").slice(0, 25) } });
  if (error) return { ok: false, error: friendly(error, "update_my_profile") };
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile saved" };
}
