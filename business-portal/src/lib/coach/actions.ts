"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { allow } from "@/lib/auth/rate-limit";
import { getAccess } from "@/lib/auth/session";
import type { Access } from "@/lib/auth/access";
import { db, myCoach, one, rows } from "@/lib/data";
import { today } from "@/lib/dates";
import { friendly } from "@/lib/errors";
import { startDay } from "@/lib/miy-portal";
import type { Result } from "@/lib/result";
import { createAdminClient } from "@/lib/supabase/admin";
import { CoachError, newest, seal, signIn, signOut, verifyCode } from "./client";
import { EXPENSES, WAYS } from "./plan";
import { endLink, getLink } from "./sync";

const NO: Result = { ok: false, error: "Only the owner can do this." };
const owner = async (): Promise<Access | null> => { const a = await getAccess(); return a?.role === "owner" ? a : null; };

/** Signs in to the coach portal once. The password (and the two-step code, if on) is used for this one request: it is not stored and not logged. */
export async function connectCoach(input: { email: string; password: string; code?: string }): Promise<Result> {
  const a = await owner(); if (!a) return NO;
  const email = z.string().trim().toLowerCase().max(254).pipe(z.email()).safeParse(input.email), password = String(input.password ?? "");
  if (!email.success) return { ok: false, error: "Enter the email you use in MIY portal.", fieldErrors: { email: "Enter a valid email address" } };
  if (!password || password.length > 200) return { ok: false, error: "Enter your MIY portal password.", fieldErrors: { password: "Enter your password" } };
  if (!(await allow({ action: "coach-link", limit: 8, windowSeconds: 900, subject: a.userId }))) return { ok: false, error: "Too many attempts. Wait a few minutes and try again." };
  const admin = createAdminClient(), { link, ready } = await getLink(a.businessId); if (!admin || !ready) return { ok: false, error: "The database has not had its latest update yet." };
  try {
    const s = await signIn(email.data, password), stop = async (error: string, fieldErrors?: Record<string, string>): Promise<Result> => { await signOut(s.session); return { ok: false, error, fieldErrors }; };
    if (s.factor) {
      const code = String(input.code ?? "").replace(/\s/g, ""), ask = { code: "6-digit code" };
      if (!/^\d{6}$/.test(code)) return await stop("Two-step sign-in is on. Enter the 6-digit code from your authenticator app.", ask);
      try { s.session = await verifyCode(s.session, s.factor, code); } catch (e) { if (e instanceof CoachError) return await stop(e.message, ask); throw e; }
    }
    if (!(await newest(s.session))) return await stop("There are no records in this MIY portal account. In MIY portal, check that it says Synced, and use the same email here.");
    if (link?.coach_user && link.coach_user !== s.user) {
      const n = await admin.from("coach_records").select("ref", { head: true, count: "exact" }).eq("business_id", a.businessId);
      if (n.error || n.count) return await stop("This is another MIY portal account than before. Use the first one, so that nothing is entered twice.");
    }
    const d = await db(), biz = await one(d.from("businesses").select("financial_year_start").single()), now = { coach_user: s.user, email: s.email, session: seal(s.session), error: null, busy_until: null, done: null };
    const { error } = link ? await admin.from("coach_link").update(now).eq("business_id", a.businessId) : await admin.from("coach_link").insert({ ...now, business_id: a.businessId, start_date: startDay(today(), Number(biz.financial_year_start)), coach_id: (await myCoach(a.userId)) || null });
    if (error) return await stop("The sign-in could not be stored. Try again.");
    if (link?.session) await endLink({ ...link }).then(() => admin.from("coach_link").update({ session: now.session }).eq("business_id", a.businessId));
    revalidatePath("/", "layout");
    return { ok: true, message: "Linked to MIY portal" };
  } catch (e) { if (!(e instanceof CoachError)) console.error("[coach-link] connect"); return { ok: false, error: e instanceof CoachError ? e.message : "Could not link right now. Try again in a moment." }; }
}

const id = z.uuid(), setup = z.object({ coach_id: id, expense_from: z.union([z.literal("owner"), id]), accounts: z.record(z.string(), z.union([z.literal(""), id])), categories: z.record(z.string(), z.union([z.literal(""), id])) });
export async function saveCoachSetup(raw: unknown): Promise<Result> {
  const a = await owner(); if (!a) return NO;
  const v = setup.safeParse(raw); if (!v.success) return { ok: false, error: "Choose the coach and where expenses are paid from." };
  const d = await db(), [banks, cats, coaches] = await Promise.all([rows(d.from("bank_accounts").select("id")), rows(d.from("expense_categories").select("id")), rows(d.from("coaches").select("id"))]);
  const has = (l: { id?: string }[], x: string) => !x || l.some((r) => r.id === x), pick = (names: readonly string[], v: Record<string, string>) => Object.fromEntries(names.map((n) => [n, v[n] ?? ""]));
  const accounts = pick(WAYS, v.data.accounts), categories = pick(EXPENSES.map(([n]) => n), v.data.categories);
  if (!has(coaches, v.data.coach_id) || (v.data.expense_from !== "owner" && !has(banks, v.data.expense_from)) || !Object.values(accounts).every((x) => has(banks, x)) || !Object.values(categories).every((x) => has(cats, x))) return { ok: false, error: "Reload the page and choose again." };
  const { error } = await createAdminClient()!.from("coach_link").update({ coach_id: v.data.coach_id, expense_from: v.data.expense_from, accounts, categories, done: null }).eq("business_id", a.businessId);
  if (error) return { ok: false, error: "This could not be saved. Try again." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Set-up saved" };
}

export async function decideCoach(unit: string, action: "ignore" | "retry" | "same" | "new"): Promise<Result> {
  const a = await owner(); if (!a) return NO;
  const { error } = await (await db()).rpc("coach_decide", { p_business: a.businessId, p: { unit: String(unit).slice(0, 120), action } });
  if (error) return { ok: false, error: friendly(error, "coach_decide") };
  await createAdminClient()!.from("coach_link").update({ done: null }).eq("business_id", a.businessId); // the next run looks at everything again
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function disconnectCoach(): Promise<Result> {
  const a = await owner(); if (!a) return NO;
  const { link } = await getLink(a.businessId); if (link) await endLink(link);
  revalidatePath("/", "layout");
  return { ok: true, message: "Link removed. What was posted stays." };
}
