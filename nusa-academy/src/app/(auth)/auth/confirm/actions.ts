"use server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { signupNext } from "@/lib/auth/signup-next";
import { createClient } from "@/lib/supabase/server";

const TYPES: EmailOtpType[] = ["invite", "recovery", "signup", "email", "magiclink", "email_change"];

/**
 * Uses the one-time link from the email. It runs only when the person taps
 * Continue: email apps that open links to check them never press it, so they
 * cannot use the link up first.
 */
export async function confirmEmailLink(formData: FormData) {
  const token_hash = String(formData.get("token_hash") ?? "");
  const type = String(formData.get("type") ?? "") as EmailOtpType;
  const nextParam = String(formData.get("next") ?? "");
  if (!token_hash || token_hash.length > 200 || !TYPES.includes(type)) redirect("/login?error=link");

  const fallback = type === "recovery" || type === "invite" ? "/reset-password" : "/";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : fallback;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ type, token_hash });
  if (error) redirect("/login?error=link");
  redirect(next === "/" ? (signupNext(data.user) ?? "/") : next);
}
