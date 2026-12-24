"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { SITE_URL, isSupabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { friendly } from "@/lib/errors";
import type { Result } from "@/lib/result";
import { timingSafeEqual } from "node:crypto";
import { safeNext } from "./access";
import { allow } from "./rate-limit";
import { getUserId } from "./session";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z.string().min(10).max(72).regex(/[A-Za-z]/).regex(/[0-9]/);
const NOT_READY: Result = { ok: false, error: "The portal is not connected to its database yet." };
const TOO_MANY: Result = { ok: false, error: "Too many attempts. Wait a few minutes and try again." };
const WEAK = "Use at least 10 characters with a letter and a number.";
const log = (where: string, e: { code?: string; status?: number }) => console.error("[auth]", where, e.code ?? e.status); // never the address or password

export async function login(input: { email: string; password: string }, next?: string): Promise<Result> {
  if (!isSupabaseConfigured) return NOT_READY;
  const e = email.safeParse(input.email);
  if (!e.success) return { ok: false, error: "Enter a valid email address.", fieldErrors: { email: "Enter a valid email address" } };
  if (!input.password || input.password.length > 200) return { ok: false, error: "Enter your password.", fieldErrors: { password: "Enter your password" } };
  if (!(await allow({ action: "login", limit: 10, windowSeconds: 600, subject: e.data }))) return TOO_MANY;
  const db = await createClient();
  const { error } = await db.auth.signInWithPassword({ email: e.data, password: input.password });
  if (error) {
    if (error.code === "invalid_credentials" || error.code === "email_not_confirmed") return { ok: false, error: "Incorrect email or password." };
    log("login", error);
    return { ok: false, error: "Could not sign you in right now. Try again in a moment." };
  }
  await db.rpc("claim_invitations");
  await db.rpc("log_activity", { p_action: "sign_in" });
  redirect(safeNext(next));
}

export async function logout(): Promise<void> {
  const db = await createClient();
  await db.rpc("log_activity", { p_action: "sign_out" });
  await db.auth.signOut();
  redirect("/login");
}

export async function requestReset(input: { email: string }): Promise<Result> {
  if (!isSupabaseConfigured) return NOT_READY;
  const e = email.safeParse(input.email);
  if (!e.success) return { ok: false, error: "Enter a valid email address.", fieldErrors: { email: "Enter a valid email address" } };
  if (!(await allow({ action: "reset", limit: 5, windowSeconds: 3600 })) || !(await allow({ action: "reset-email", limit: 3, windowSeconds: 3600, subject: e.data }))) return TOO_MANY;
  const { error } = await (await createClient()).auth.resetPasswordForEmail(e.data, { redirectTo: `${SITE_URL}/auth/confirm` });
  if (error) log("reset", error);
  return { ok: true, message: "If that address has a login, a reset link is on its way." }; // the same answer either way
}

export async function setPassword(input: { password: string; confirm: string }): Promise<Result> {
  if (!password.safeParse(input.password).success) return { ok: false, error: WEAK, fieldErrors: { password: WEAK } };
  if (input.password !== input.confirm) return { ok: false, error: "The passwords do not match.", fieldErrors: { confirm: "The passwords do not match" } };
  if (!(await getUserId())) return { ok: false, error: "This link has expired. Ask for a new one." };
  const db = await createClient();
  const { error } = await db.auth.updateUser({ password: input.password });
  if (error) {
    if (error.code === "same_password") return { ok: false, error: "Choose a password you have not used before." };
    if (error.code === "weak_password") return { ok: false, error: WEAK };
    log("password", error);
    return { ok: false, error: "Could not save the password. Ask for a new link and try again." };
  }
  await db.auth.signOut({ scope: "others" });
  redirect("/dashboard");
}

const otp = z.object({ token_hash: z.string().min(10).max(500), type: z.enum(["recovery", "invite", "email", "email_change"]) });
/** The one-time link is only used up when the person taps the button, so mail and chat previews cannot spend it. */
export async function confirmLink(form: FormData): Promise<void> {
  const p = otp.safeParse({ token_hash: form.get("token_hash"), type: form.get("type") });
  if (!p.success || !isSupabaseConfigured) redirect("/login?error=link");
  const db = await createClient();
  const { error } = await db.auth.verifyOtp(p.data);
  if (error) { log("verify", error); redirect("/login?error=link"); }
  await db.rpc("claim_invitations");
  redirect(p.data.type === "recovery" || p.data.type === "invite" ? "/reset-password" : "/dashboard");
}

/** First-time set-up: works once, only with the SETUP_CODE that is stored on the server. */
export async function setupBusiness(input: { code: string; legal_name: string; trade_name: string; registration_number: string; full_name: string; email: string; password: string }): Promise<Result> {
  const admin = createAdminClient();
  const code = (process.env.SETUP_CODE ?? "").trim();
  if (!admin || code.length < 12) return { ok: false, error: "Set-up is not switched on. Add SUPABASE_SECRET_KEY and a SETUP_CODE of at least 12 characters on the server." };
  if (!(await allow({ action: "setup", limit: 10, windowSeconds: 3600 }))) return TOO_MANY;
  const given = Buffer.from(String(input.code ?? "").trim()), want = Buffer.from(code);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return { ok: false, error: "That set-up code is not right.", fieldErrors: { code: "Check the code" } };
  const e = email.safeParse(input.email);
  if (!e.success) return { ok: false, error: "Enter a valid email address.", fieldErrors: { email: "Enter a valid email address" } };
  if (!password.safeParse(input.password).success) return { ok: false, error: WEAK, fieldErrors: { password: WEAK } };
  if (!input.legal_name?.trim() || !input.full_name?.trim()) return { ok: false, error: "Enter the business name and your name." };
  const { count } = await admin.from("businesses").select("id", { count: "exact", head: true });
  if (count) return { ok: false, error: "The business is already set up. Sign in instead." };
  const { data, error } = await admin.auth.admin.createUser({ email: e.data, password: input.password, email_confirm: true, user_metadata: { full_name: input.full_name.trim().slice(0, 120) } });
  let uid = data?.user?.id;
  if (error && error.code === "email_exists") uid = (await admin.from("profiles").select("id").eq("email", e.data).maybeSingle()).data?.id; // an earlier attempt stopped half way
  if (!uid) { if (error) log("setup", error); return { ok: false, error: "Could not create the owner login. Try again." }; }
  const { error: e2 } = await admin.rpc("create_business", { p_owner: uid, p: { legal_name: input.legal_name.trim().slice(0, 200), trade_name: input.trade_name?.trim().slice(0, 200), registration_number: input.registration_number?.trim().slice(0, 40) } });
  if (e2) return { ok: false, error: friendly(e2, "create_business") };
  redirect("/login?ready=1");
}
