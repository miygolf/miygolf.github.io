"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { DEMO_MODE, DEMO_OFF } from "@/lib/demo";
import { SITE_URL, isSupabaseConfigured } from "@/lib/env";
import { echo, friendlyError, type ActionState } from "@/lib/errors";
import { bookingPath } from "@/lib/auth/signup-next";
import { createClient } from "@/lib/supabase/server";

const NOT_CONFIGURED: ActionState = {
  ok: false,
  error: "The academy database is not connected yet. Add the Supabase keys (see DEPLOYMENT.md).",
};

function safeNext(value: FormDataEntryValue | null) {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") ? v : "/";
}

/** Say what really went wrong instead of blaming the password for every failure. */
function signInMessage(code: string | undefined, status: number | undefined) {
  if (code === "invalid_credentials") return "Email or password is incorrect.";
  if (code === "email_not_confirmed") return "Please confirm your email first — check your inbox.";
  if (code === "user_banned") return "This account is blocked. Please contact the academy.";
  if (code === "over_request_rate_limit" || status === 429) return "Too many sign-in attempts. Wait a few minutes, then try again.";
  return `Sign-in failed (${code ?? status ?? "unknown error"}). Please try again or contact the academy.`;
}

const loginSchema = z.object({
  email: z.email("Enter a valid email address").max(200),
  password: z.string().min(1, "Enter your password").max(200),
});

export async function signIn(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured) return NOT_CONFIGURED;
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message, values: echo(formData) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return {
      ok: false,
      values: echo(formData),
      error: signInMessage(error.code, error.status),
    };
  }
  redirect(safeNext(formData.get("next")));
}

const phoneRe = /^\+?[0-9 ()-]{7,20}$/;
const signupSchema = z
  .object({
    full_name: z.string().trim().min(2, "Enter your full name").max(120),
    email: z.email("Enter a valid email address").max(200),
    phone: z.string().trim().max(20).refine((v) => v === "" || phoneRe.test(v), "Enter a valid phone number, e.g. +60 12-345 6789"),
    password: z.string().min(8, "Use at least 8 characters").max(72),
    account_type: z.enum(["student", "parent"]),
    is_adult: z.boolean(),
    pdpa_consent: z.literal(true, { error: "You must agree to the privacy notice to create an account" }),
    marketing_consent: z.boolean(),
  })
  .refine((d) => d.account_type !== "student" || d.is_adult, {
    path: ["is_adult"],
    message: "Golfers under 18 must be registered by a parent or guardian. Choose “Parent / Guardian”.",
  });

export async function signUp(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured) return NOT_CONFIGURED;
  if (DEMO_MODE) return { ok: false, error: `Creating accounts: ${DEMO_OFF} Sign in with a demo account instead.`, values: echo(formData) };
  const parsed = signupSchema.safeParse({
    full_name: formData.get("full_name"),
    email: formData.get("email"),
    phone: formData.get("phone") ?? "",
    password: formData.get("password"),
    account_type: formData.get("account_type"),
    is_adult: formData.get("is_adult") === "on",
    pdpa_consent: formData.get("pdpa_consent") === "on",
    marketing_consent: formData.get("marketing_consent") === "on",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors, values: echo(formData) };
  }
  const d = parsed.data;
  const next = bookingPath(formData.get("next"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: d.email,
    password: d.password,
    options: {
      emailRedirectTo: `${SITE_URL}/auth/callback`,
      data: {
        full_name: d.full_name,
        phone: d.phone,
        account_type: d.account_type,
        is_adult: String(d.is_adult),
        pdpa_consent: "true",
        marketing_consent: String(d.marketing_consent),
        ...(next ? { signup_next: next } : {}),
      },
    },
  });
  if (error) return { ok: false, error: friendlyError(error), values: echo(formData) };
  if (data.session) redirect(next ?? "/");
  return { ok: true, message: `Almost there — we sent a confirmation link to ${d.email}.` };
}

export async function requestPasswordReset(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured) return NOT_CONFIGURED;
  if (DEMO_MODE) return { ok: false, error: `Password emails: ${DEMO_OFF}` };
  const email = z.email().safeParse(formData.get("email"));
  if (!email.success) return { ok: false, error: "Enter a valid email address" };
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email.data, { redirectTo: `${SITE_URL}/auth/callback?next=/reset-password` });
  // Same answer whether or not the account exists (no account enumeration).
  return { ok: true, message: "If an account exists for that email, a reset link is on its way." };
}

export async function updatePassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (DEMO_MODE) return { ok: false, error: `Changing the password: ${DEMO_OFF}` };
  const password = z.string().min(8, "Use at least 8 characters").max(72).safeParse(formData.get("password"));
  if (!password.success) return { ok: false, error: password.error.issues[0]?.message };
  if (formData.get("password") !== formData.get("confirm")) return { ok: false, error: "Passwords do not match" };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) return { ok: false, error: friendlyError(error) };
  redirect("/");
}
