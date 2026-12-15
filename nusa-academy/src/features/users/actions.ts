"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/access";
import { DEMO_MODE, DEMO_OFF } from "@/lib/demo";
import { SITE_URL } from "@/lib/env";
import { friendlyError, type ActionState } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { canGrantRole } from "./roles";

const roleKey = z.enum(["super_admin", "owner", "manager", "coach", "student", "parent"]);

function refresh() {
  revalidatePath("/admin/users");
  revalidatePath("/manager/users");
}

export async function grantRoleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requirePermission("users.manage");
    const userId = z.uuid().parse(formData.get("user_id"));
    const role = roleKey.parse(formData.get("role"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("grant_role", { p_user_id: userId, p_role_key: role });
    if (error) return { ok: false, error: friendlyError(error) };
    refresh();
    return { ok: true, message: "Role granted." };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

export async function revokeRoleAction(formData: FormData): Promise<void> {
  await requirePermission("users.manage");
  if (DEMO_MODE) return; // the buttons are hidden in the demo
  const userId = z.uuid().parse(formData.get("user_id"));
  const role = roleKey.parse(formData.get("role"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_role", { p_user_id: userId, p_role_key: role });
  if (error) throw new Error(friendlyError(error));
  refresh();
}

export async function setStatusAction(formData: FormData): Promise<void> {
  await requirePermission("users.manage");
  if (DEMO_MODE) return; // the buttons are hidden in the demo
  const userId = z.uuid().parse(formData.get("user_id"));
  const status = z.enum(["active", "suspended"]).parse(formData.get("status"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_profile_status", { p_user_id: userId, p_status: status });
  if (error) throw new Error(friendlyError(error));
  refresh();
}

const inviteSchema = z.object({
  email: z.email("Enter a valid email address").max(200),
  full_name: z.string().trim().min(2, "Enter the person's name").max(120),
  role: roleKey.exclude(["super_admin"]),
});

/**
 * Invites a coach / manager (or a student/parent the academy registers).
 * The invite email is sent with the service-role client (server only);
 * the role itself is granted through the grant_role RPC with the CALLER's
 * session, so the database checks the caller's permission.
 */
export async function inviteUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const access = await requirePermission("users.manage");
    if (DEMO_MODE) return { ok: false, error: `Invitations: ${DEMO_OFF}` };
    const parsed = inviteSchema.safeParse({
      email: formData.get("email"),
      full_name: formData.get("full_name"),
      role: formData.get("role"),
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
    const { email, full_name, role } = parsed.data;
    if (!canGrantRole(access.roles, role)) {
      return { ok: false, error: role === "manager" ? "Only a Super Admin or the Owner can invite managers." : "Only a Super Admin can invite an Owner." };
    }

    const admin = createAdminClient();
    if (!admin) {
      return { ok: false, error: "Inviting needs the server key SUPABASE_SECRET_KEY to be set on the server (see DEPLOYMENT.md)." };
    }

    const supabase = await createClient();
    let userId: string | undefined;
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { account_type: "staff_invite", full_name, pdpa_consent: "false" },
      redirectTo: `${SITE_URL}/auth/callback?next=/reset-password`,
    });
    if (error) {
      // Already registered → just grant the role to the existing account.
      const { data: existing } = await supabase.from("profiles").select("id").ilike("email", email).maybeSingle();
      if (!existing) return { ok: false, error: friendlyError(error) };
      userId = existing.id;
    } else {
      userId = data.user?.id;
    }
    if (!userId) return { ok: false, error: "The invitation could not be created." };

    const { error: grantError } = await supabase.rpc("grant_role", { p_user_id: userId, p_role_key: role });
    if (grantError) return { ok: false, error: friendlyError(grantError) };
    refresh();
    return { ok: true, message: error ? `${email} already had an account — role added.` : `Invitation sent to ${email}.` };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

/**
 * Sends a fresh invitation to someone who has never signed in (invite links
 * expire), or a "set your password" link to anyone else.
 */
export async function resendInviteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requirePermission("users.manage");
    if (DEMO_MODE) return { ok: false, error: `Invitation emails: ${DEMO_OFF}` };
    const userId = z.uuid().parse(formData.get("user_id"));
    const supabase = await createClient();
    const { data: profile } = await supabase.from("profiles").select("email, full_name").eq("id", userId).maybeSingle();
    if (!profile?.email) return { ok: false, error: "This person has no email address." };
    const admin = createAdminClient();
    if (!admin) {
      return { ok: false, error: "Inviting needs the server key SUPABASE_SECRET_KEY to be set on the server (see DEPLOYMENT.md)." };
    }
    // Only for people who have never signed in (granting a role marks the
    // profile active, so the profile status cannot tell).
    const { data: account, error: accountError } = await admin.auth.admin.getUserById(userId);
    if (accountError || !account?.user) return { ok: false, error: "This account was not found." };
    const redirectTo = `${SITE_URL}/auth/callback?next=/reset-password`;
    if (account.user.last_sign_in_at) {
      // Signed in before (perhaps only through the invite link, without
      // choosing a password): send a "set your password" link instead.
      const { error: resetError } = await admin.auth.resetPasswordForEmail(profile.email, { redirectTo });
      if (resetError) return { ok: false, error: friendlyError(resetError) };
      return { ok: true, message: `A “set your password” link was sent to ${profile.email}.` };
    }
    const { error } = await admin.auth.admin.inviteUserByEmail(profile.email, {
      data: { account_type: "staff_invite", full_name: profile.full_name, pdpa_consent: "false" },
      redirectTo,
    });
    if (error) {
      const { error: resetError } = await admin.auth.resetPasswordForEmail(profile.email, { redirectTo });
      if (resetError) return { ok: false, error: friendlyError(resetError) };
      return { ok: true, message: `A “set your password” link was sent to ${profile.email}.` };
    }
    return { ok: true, message: `A new invitation was sent to ${profile.email}.` };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}
