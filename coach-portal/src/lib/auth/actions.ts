"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { SITE_URL, isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { allow } from "./rate-limit";
import { homePathFor, postLoginPath, safeNextPath } from "./routing";
import {
  clientStatusSchema,
  fieldErrorsFrom,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  type ActionResult,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
} from "./schemas";
import { getSessionProfile, requireCoach } from "./session";

const NOT_CONFIGURED: ActionResult = { ok: false, error: "The portal is not connected to its database yet. Please contact your coach." };
const TOO_MANY: ActionResult = { ok: false, error: "Too many attempts. Please wait a few minutes and try again." };

/** Never log passwords, tokens or personal details: only the error code. */
function logAuthError(where: string, error: { code?: string; status?: number } | null) {
  console.error(`[auth] ${where} failed`, { code: error?.code, status: error?.status });
}

export async function login(input: LoginInput, next?: string): Promise<ActionResult> {
  if (!isSupabaseConfigured) return NOT_CONFIGURED;
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };

  if (!(await allow({ action: "login", limit: 10, windowSeconds: 600, subject: parsed.data.email }))) return TOO_MANY;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === "invalid_credentials") return { ok: false, error: "Incorrect email or password." };
    if (error.code === "email_not_confirmed") return { ok: false, error: "Please confirm your email first. Check your inbox for the confirmation link." };
    logAuthError("login", error);
    return { ok: false, error: "We could not sign you in right now. Please try again in a moment." };
  }

  const profile = await getSessionProfile();
  if (!profile) {
    await supabase.auth.signOut();
    return { ok: false, error: "Your account profile could not be found. Please contact your coach." };
  }
  redirect(postLoginPath(profile, next));
}

export async function register(input: RegisterInput): Promise<ActionResult> {
  if (!isSupabaseConfigured) return NOT_CONFIGURED;
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const { fullName, email, phone, password } = parsed.data;

  if (!(await allow({ action: "register", limit: 5, windowSeconds: 3600 }))) return TOO_MANY;

  const supabase = await createClient();
  // The role is NOT sent: the database trigger always creates a pending client.
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName, phone: phone ?? null }, emailRedirectTo: `${SITE_URL}/auth/confirm` },
  });
  if (error) {
    if (error.code === "weak_password") return { ok: false, error: "That password is too easy to guess. Try a longer one." };
    if (error.code === "over_email_send_rate_limit" || error.status === 429) return TOO_MANY;
    logAuthError("register", error);
    return { ok: false, error: "We could not create your account right now. Please try again in a moment." };
  }
  // With e-mail confirmation on there is no session yet. Either way the account is "pending".
  if (data.session) redirect("/pending-approval");
  return { ok: true, message: "Check your email to confirm your address. After that, Coach Iqbal will review and approve your account." };
}

export async function requestPasswordReset(input: ForgotPasswordInput): Promise<ActionResult> {
  if (!isSupabaseConfigured) return NOT_CONFIGURED;
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter a valid email address.", fieldErrors: fieldErrorsFrom(parsed.error) };

  if (!(await allow({ action: "forgot", limit: 5, windowSeconds: 3600 }))) return TOO_MANY;
  if (!(await allow({ action: "forgot-email", limit: 3, windowSeconds: 3600, subject: parsed.data.email }))) return TOO_MANY;

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo: `${SITE_URL}/auth/confirm` });
  if (error) logAuthError("forgot-password", error);
  // Same answer whether or not the address exists (no account enumeration).
  return { ok: true, message: "If an account exists for that email, a reset link is on its way." };
}

export async function resetPassword(input: ResetPasswordInput): Promise<ActionResult> {
  if (!isSupabaseConfigured) return NOT_CONFIGURED;
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };

  const profile = await getSessionProfile();
  if (!profile) return { ok: false, error: "This reset link has expired. Request a new one." };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") return { ok: false, error: "Choose a password you have not used before." };
    if (error.code === "weak_password") return { ok: false, error: "That password is too easy to guess. Try a longer one." };
    logAuthError("reset-password", error);
    return { ok: false, error: "We could not update your password. Please try again." };
  }
  redirect(homePathFor(profile));
}

export async function logout(): Promise<void> {
  if (isSupabaseConfigured) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}

const otpSchema = z.object({
  token_hash: z.string().min(10).max(500),
  type: z.enum(["signup", "recovery", "email", "invite", "magiclink", "email_change"]),
  next: z.string().optional(),
});

/**
 * E-mail links open a page with a "Continue" button; the one-time token is only
 * used when the person taps it, so mail scanners that pre-open links cannot burn it.
 */
export async function confirmEmailLink(formData: FormData): Promise<void> {
  const parsed = otpSchema.safeParse({
    token_hash: formData.get("token_hash"),
    type: formData.get("type"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success || !isSupabaseConfigured) redirect("/login?error=link");

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: parsed.data.token_hash, type: parsed.data.type });
  if (error) {
    logAuthError("verify-otp", error);
    redirect("/login?error=link");
  }
  // Invited clients and password resets both end on "choose a password".
  if (parsed.data.type === "recovery" || parsed.data.type === "invite") redirect("/reset-password");
  redirect(safeNextPath(parsed.data.next) ?? "/");
}

/** Coach-only: approve, reject, suspend or reactivate a client. The database enforces the allowed transitions. */
export async function setClientStatus(input: z.input<typeof clientStatusSchema>): Promise<ActionResult> {
  await requireCoach();
  const parsed = clientStatusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("coach_set_client_status", { p_client: parsed.data.clientId, p_status: parsed.data.status });
  if (error) {
    logAuthError("set-client-status", error);
    return { ok: false, error: error.message.includes("not allowed") ? "That change is not allowed for this client's current status." : "Could not update the client. Please try again." };
  }
  revalidatePath("/coach", "layout");
  const verb = { active: "approved", rejected: "rejected", suspended: "suspended" }[parsed.data.status];
  return { ok: true, message: `Client ${verb}.` };
}
