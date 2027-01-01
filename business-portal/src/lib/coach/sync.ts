import "server-only";
import type { Access } from "@/lib/auth/access";
import { people } from "@/lib/data";
import { today } from "@/lib/dates";
import { friendly } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CoachError, newest, readAll, refresh, seal, signOut, unseal, type Session } from "./client";
import { diff, plan, planStudents, waitFor, type Bank, type State, type Unit } from "./plan";

export interface Link { business_id: string; coach_user: string | null; email: string; session: string | null; start_date: string; coach_id: string | null; accounts: Record<string, string>; expense_from: string; categories: Record<string, string>; done: string | null; ran_at: string | null; busy_until: string | null; error: string | null; held: number; late: number }
export interface Ran { state: "off" | "busy" | "same" | "done" | "error"; posted?: number; issues?: number; error?: string }
const AGAIN = 30 * 60e3, BUSY = 90e3, BUDGET = 40e3, BATCH = 20;

/** The stored link, or null (not linked, or the database has not had this update yet). Never send the whole row to the browser. */
export async function getLink(business: string): Promise<{ link: Link | null; ready: boolean }> {
  const admin = createAdminClient(); if (!admin) return { link: null, ready: false };
  const { data, error } = await admin.from("coach_link").select("*").eq("business_id", business).maybeSingle();
  return { link: (data as Link | null) ?? null, ready: !error };
}
const save = async (business: string, v: Record<string, unknown>) => { const { error } = await createAdminClient()!.from("coach_link").update(v).eq("business_id", business); if (error) throw new Error(`coach_link ${error.code}`); };

/** The signed-in session, renewed and stored first when it is about to end. */
async function pass(l: Link): Promise<Session> {
  const s = l.session ? unseal(l.session) : null; if (!s) throw new CoachError("Sign in to MIY portal again.", true);
  if (s.exp - 120 > Date.now() / 1000) return s;
  const n = await refresh(s); await save(l.business_id, { session: seal(n) }); return n;
}

/**
 * One run: is there anything new, read everything, compare, post what changed. The caller has checked that this is the owner;
 * the database checks it again, because everything is posted with the owner's own sign-in.
 */
export async function runSync(a: Access, opt: { force?: boolean; all?: boolean } = {}): Promise<Ran> {
  const { link } = await getLink(a.businessId); if (!link?.session || !link.expense_from) return { state: "off" }; // not linked, or the accounts are not chosen yet
  const admin = createAdminClient()!, began = Date.now(); const now = new Date(began).toISOString();
  if (link.busy_until && Date.parse(link.busy_until) > began) return { state: "busy" };
  // Taken only if nobody took it since it was read. Plain filters: an or() is also applied to the changed row and finds nothing.
  const take = admin.from("coach_link").update({ busy_until: new Date(began + BUSY).toISOString() }).eq("business_id", a.businessId), lock = await (link.busy_until ? take.eq("busy_until", link.busy_until) : take.is("busy_until", null)).select("session").maybeSingle();
  if (lock.error) { console.error("[coach-link] lock", lock.error.code); return { state: "error", error: "The database could not be reached." }; }
  if (!lock.data) return { state: "busy" };
  link.session = lock.data.session as string | null;
  const end = async (r: Ran, v: Record<string, unknown> = {}) => { await save(a.businessId, { busy_until: null, error: r.error ?? null, ...v }); return r; };
  try {
    const s = await pass(link), top = await newest(s);
    if (!opt.force && !link.error && link.done && top && Date.parse(top) === Date.parse(link.done) && link.ran_at && began - Date.parse(link.ran_at) < AGAIN) return await end({ state: "same" });
    const rows = await readAll(s);
    if ((await newest(s)) !== top) return await end({ state: "busy" }); // the phone was saving at that moment: the next run gets all of it
    const db = await createClient(), day = today(), count = { posted: 0, issues: 0 };
    const state = async (): Promise<State> => { const { data, error } = await db.rpc("coach_state", { p_business: a.businessId }); if (error) throw new CoachError(friendly(error, "coach_state")); return data as State; };
    const post = async (units: Unit[]) => {
      for (let i = 0; i < units.length; i += BATCH) {
        if (Date.now() - began > BUDGET) return false;
        const { data, error } = await db.rpc("coach_sync", { p_business: a.businessId, p: { seen: top || now, units: units.slice(i, i + BATCH) } }); if (error) throw new CoachError(friendly(error, "coach_sync"));
        const r = data as { ok: number; issues: number }; count.posted += r.ok; count.issues += r.issues;
      }
      return true;
    };
    let st = await state();
    const who = planStudents(rows, st, await people(), day).filter((u) => st.units[u.unit]?.s !== "ignored");
    if (who.length) { if (!(await post(who))) return await end({ state: "done", ...count }); st = await state(); }
    const banks = await db.from("bank_accounts").select("id, kind, account_name").eq("is_active", true); if (banks.error) throw new CoachError(friendly(banks.error, "bank_accounts"));
    const p = plan(rows, { start: link.start_date, accounts: link.accounts, expenseFrom: link.expense_from, categories: link.categories }, (banks.data ?? []) as Bank[], day), work = diff(p, st, opt.all);
    const finished = await post(waitFor(work.send, st));
    return await end({ state: "done", ...count }, { ran_at: new Date().toISOString(), held: work.held, late: p.late, ...(finished ? { done: top || null } : { done: null }) });
  } catch (e) {
    const known = e instanceof CoachError; if (!known) console.error("[coach-link]", e instanceof Error ? e.message.slice(0, 120) : "failed");
    return await end({ state: "error", error: known ? e.message : "The update stopped halfway. It goes on by itself next time." }, known && e.signedOut ? { session: null } : {}).catch((): Ran => ({ state: "error", error: "The database could not be reached." }));
  }
}

export async function endLink(l: Link): Promise<void> { const s = l.session ? unseal(l.session) : null; if (s) await signOut(s.exp > Date.now() / 1000 ? s : await refresh(s).catch(() => s)); await save(l.business_id, { session: null, busy_until: null, error: null }); }
