/**
 * What the business portal should hold for the records of the MIY coach portal. Pure rules, no network and no database.
 * One "unit" is one student, one package (its sale, lessons, payments, end), one single lesson (and its payment), one expense
 * or one time of own pay ("My pay" there, an owner drawing here: never an expense).
 * An expense is one of the coach portal, or a business cost of Nusa Planner (same account, rows pln_tx).
 * Each record in it has a fixed name (ref) and a fingerprint (hash) of what matters for the accounts, so that the database
 * posts it once, sees when it was changed, and leaves everything else alone (public.coach_sync).
 */
import { createHash } from "node:crypto";
import { addDays, isDate } from "../dates";
import { fromSen } from "../money";
import { cleanPhone, lessonKind, match, normal, phoneKey, studentFor, type Person } from "../miy-portal";

export interface CoachRow { col: string; id: string; data: Record<string, unknown> | null; deleted: boolean }
export interface CoachSettings { start: string; accounts: Record<string, string>; expenseFrom: string; categories: Record<string, string> }
export interface UnitRecord { ref: string; kind: string; date: string; hash: string; [k: string]: unknown }
export interface Unit { unit: string; kind: "student" | "package" | "lesson" | "expense"; student?: string; label: string; hash: string; old?: boolean; problem?: string; data?: Record<string, unknown>; records: UnitRecord[] }
export interface State { units: Record<string, { h: string; s: "ok" | "issue" | "ignored" }>; records: Record<string, [string, string]>; drawings?: boolean }
export interface Bank { id: string; kind: string; account_name?: string }

export const COLS = ["portal_students", "portal_packs", "portal_lessons", "pt2_exps", "pt2_draws", "pln_tx"] as const;
/** The payment and expense types the coach portal offers. "Other" also stands for a payment without a type. */
export const WAYS = ["Cash", "DuitNow / QR", "Bank transfer", "E-wallet", "Card", "Other"] as const;
const CODES: Record<string, string> = { Cash: "cash", "DuitNow / QR": "duitnow_qr", "Bank transfer": "bank_transfer", "E-wallet": "e_wallet", Card: "card" };
export const EXPENSES: [string, string][] = [["Range fee", "Driving range"], ["Balls & gear", "Training equipment"], ["Travel", "Coaching travel"], ["Food", "Other"], ["Marketing", "Marketing"], ["Phone & software", "Phone"], ["Training", "Coaching tools"], ["Other", "Other"]];

type Obj = Record<string, unknown>;
const str = (v: unknown, max = 200) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, max).trim() : "");
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const sen = (v: unknown) => Math.round(num(v) * 100);
const group = <T, K>(xs: T[], f: (x: T) => K) => { const m = new Map<K, T[]>(); for (const x of xs) { const k = f(x), l = m.get(k); if (l) l.push(x); else m.set(k, [x]); } return m; };
const two = (n: number) => Math.round(n * 100) / 100;
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === "object") : []);
const day = (v: unknown) => { const s = str(v, 10); return isDate(s) ? s : ""; };
export const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 20);
const wayOf = (v: unknown) => { const w = str(v, 40); return (WAYS as readonly string[]).includes(w) ? w : "Other"; };
/** The first few letters of a method are not enough for the books: an unknown one follows the kind of account it goes to. */
const code = (way: string, bank: string, banks: Bank[]) => CODES[way] ?? (banks.find((b) => b.id === bank)?.kind === "cash" ? "cash" : "bank_transfer");

const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
/** The bank account here for the account named in MIY portal: the same name, else the only one with its first word. */
function bankFor(name: string, banks: Bank[], cash: string): string {
  if (name === "Cash") return cash || (banks.find((b) => b.kind === "cash")?.id ?? "");
  const full = plain(name), first = plain(name.split(/\s+/)[0] ?? ""), same = banks.filter((b) => plain(b.account_name ?? "") === full);
  const near = same.length ? same : banks.filter((b) => first.length >= 3 && plain(b.account_name ?? "").includes(first));
  return near.length === 1 ? near[0]!.id : "";
}
/** facts = what the fingerprint covers; more = settings that may change later without posting old records again. */
const rec = (ref: string, kind: string, date: string, facts: Obj, more: Obj = {}): UnitRecord => ({ ref, kind, date, ...facts, ...more, hash: hash([kind, date, facts]) });
const unitHash = (u: Omit<Unit, "hash">) => hash([u.problem ?? "", u.records.map((r) => [r.ref, r.hash])]);

export interface Plan { units: Unit[]; known: Set<string>; late: number }

export function plan(rows: CoachRow[], set: CoachSettings, banks: Bank[], today: string): Plan {
  const all = (col: string) => rows.filter((r) => r.col === col), alive = (col: string) => all(col).filter((r) => !r.deleted && r.data).map((r): Obj => ({ ...r.data, id: r.id }));
  const students = new Map(alive("portal_students").map((s) => [str(s.id), str(s.name, 160)])), packs = alive("portal_packs"), lessons = alive("portal_lessons"), start = set.start, units: Unit[] = [];
  const add = (u: Omit<Unit, "hash">) => {
    const lost = u.records.find((r) => r.acct && r.pay !== "owner" && !r.bank_account_id);
    const full = lost && !u.problem ? { ...u, problem: `MIY portal says "${String(lost.acct)}", and no one bank account here has that name. Add or rename the account under Banking, then tap Update now.` } : u;
    units.push({ ...full, hash: unitHash(full) });
  };
  const given = (l: Obj) => l.status === "done" || l.status === "noshow", now = (d: string) => d >= start && d <= today;
  // an account chosen in MIY portal wins over the choice per payment type; without one nothing changes (same fingerprint)
  const money = (x: Obj) => { const way = wayOf(x.method), acct = str(x.acct, 60), bank = acct ? bankFor(acct, banks, set.accounts.Cash ?? "") : set.accounts[way] ?? ""; return [{ amount: fromSen(sen(x.amt)), way, ...(acct ? { acct } : {}) }, { bank_account_id: bank, method: code(way, bank, banks), reference: str(x.no ?? x.rcp, 60) }] as const; };
  const early = (what: string) => `${what} is dated before the first day of these books. Correct the date in MIY portal, or enter it here by hand and leave this out.`;

  const packUnit = (id: string, p: Obj | undefined, mine: Obj[]) => {
    const unit = `pack:${id}`, name = str(p?.name, 120) || "Package", who = str(p?.studentId ?? mine[0]?.studentId), date = day(p?.date), old = !!date && date < start, dead = !p || !!p.void, records: UnitRecord[] = [];
    const price = sen(p?.price), size = num(p?.size), end = p?.end && typeof p.end === "object" ? (p.end as Obj) : null, adj = list(p?.adj).filter((a) => !a.end && now(day(a.date) || date) && !(old && !day(a.date)));
    let problem = "";
    const did = mine.filter((l) => given(l) && now(day(l.date))).sort((a, b) => `${str(a.date)}${str(a.time)}`.localeCompare(`${str(b.date)}${str(b.time)}`));
    const free = !old && price <= 0;
    if (!dead && !old && !free && now(date)) {
      if (size <= 0) problem = "The package has no number of lessons in MIY portal.";
      records.push(rec(`${unit}:sale`, "sale", date, { name, price: fromSen(price), size: String(size) }, { type: lessonKind(name), expires: day(p.expires) >= date ? day(p.expires) : "" }));
    }
    if (!dead && !free && (old || now(date))) records.push(rec(`${unit}:size`, "size", old ? start : date, { n: two(adj.reduce((t, a) => t + num(a.n), 0)) }));
    if (dead && did.length) problem = p ? "Lessons were given on a package that is marked void." : "Lessons were given on a package that was deleted.";
    if (!dead && !old && !now(date) && did.length) problem = "A lesson was given before the package was sold. Check the dates in MIY portal.";
    for (const l of did) records.push(rec(`${unit}:lesson:${str(l.id, 60)}`, "lesson", day(l.date), { mode: free ? "free" : "package", units: String(Math.max(num(l.units) || 1, 0.5)) }, { time: clock(l.time), mins: String(Math.round(num(l.mins)) || 60), place: str(l.venue, 120), type: lessonKind(`${name} ${str(l.itemName)}`), noshow: l.status === "noshow" }));
    for (const x of list(p?.pays)) {
      const d = day(x.date) || date; if (sen(x.amt) <= 0 || d > today) continue;
      if (d < start) { if (!old) problem ||= early("A payment for this package"); continue; }
      const [facts, more] = money(x); records.push(rec(`${unit}:pay:${str(x.id, 60) || hash(x)}`, "pay", d, facts, more));
    }
    if (!dead && end && now(day(end.date)) && !free) records.push(rec(`${unit}:end`, "end", day(end.date), { was: fromSen(price), price: fromSen(Math.max(sen(end.price), 0)) }));
    for (const x of list(p?.refs)) { const d = day(x.date); if (sen(x.amt) > 0 && now(d)) { const [facts, more] = money(x); records.push(rec(`${unit}:back:${str(x.id, 60) || hash(x)}`, "refund", d, facts, more)); } }
    const only = records.length === 1 && records[0]!.kind === "size" && old; // an older package that nothing happened to
    if (!only) add({ unit, kind: "package", student: who, label: `${students.get(who) ?? "Unknown"}: ${name}${date ? `, ${date}` : ""}`, old, records, ...(problem ? { problem } : {}) });
  };
  const byPack = group(lessons.filter((l) => str(l.packId)), (l) => str(l.packId)), here = new Set(packs.map((p) => str(p.id)));
  for (const p of packs) packUnit(str(p.id), p, byPack.get(str(p.id)) ?? []);
  for (const [id, ls] of byPack) if (!here.has(id)) packUnit(id, undefined, ls);

  for (const l of lessons) {
    const fee = sen(l.fee), date = day(l.date), id = str(l.id, 80); if (l.packId || !date) continue;
    const unit = `lesson:${id}`, who = str(l.studentId), paid = day(l.paidOn), name = str(l.itemName, 100) || "Lesson", counted = l.status !== "cancelled", did = given(l) && !l.void && now(date), before = fee > 0 && ((date < start && given(l)) || (!!paid && paid < start)), records: UnitRecord[] = [];
    let problem = "";
    if (did && !(paid && paid < start && fee > 0)) records.push(rec(unit, "lesson", date, { mode: fee > 0 ? "fee" : "free", fee: fromSen(Math.max(fee, 0)), units: "1" }, info(l, name)));
    else if (did) records.push(rec(unit, "lesson", date, { mode: "package", units: "1" }, info(l, name))); // paid before the books began: part of the opening balances
    if (paid && fee > 0 && (counted || l.keepPay) && now(paid)) { const [facts, more] = money({ ...l, amt: l.fee, no: l.rcp }); records.push(rec(`${unit}:pay`, "pay", paid, facts, more)); }
    if (day(l.date) < start && paid && now(paid) && !given(l) && counted) problem = "The lesson is still marked as booked in MIY portal. Mark it as done or cancelled there.";
    if (records.length) add({ unit, kind: "lesson", student: who, label: `${students.get(who) ?? "Unknown"}: ${name}, ${date}`, old: before, records, ...(problem ? { problem } : {}) });
  }

  const expense = (unit: string, date: string, amt: number, cat: string, description: string, label: string, acct = "") => {
    const owner = acct ? acct === "Own pocket" : set.expenseFrom === "owner", bank = owner ? "" : acct ? bankFor(acct, banks, set.accounts.Cash ?? "") : set.expenseFrom;
    add({ unit, kind: "expense", label: `${label}, ${date}`, records: [rec(unit, "expense", date, { amount: fromSen(amt), cat, description, ...(acct ? { acct } : {}) }, { category_id: set.categories[cat] ?? set.categories.Other ?? "", pay: owner ? "owner" : "bank", ...(owner ? {} : { bank_account_id: bank, method: code("Other", bank, banks) }) })] });
  };
  const costs = (col: string) => alive(col).map((x) => ({ x, id: str(x.id, 80), date: day(x.date), amt: sen(x.amt) })).filter((c) => now(c.date) && c.amt > 0).sort((a, b) => `${a.date}${a.id}`.localeCompare(`${b.date}${b.id}`));
  const portal = costs("pt2_exps");
  for (const { x, id, date, amt } of portal) { const cat = str(x.cat, 60) || "Other"; expense(`exp:${id}`, date, amt, cat, str(x.note, 200) || cat, `${cat}${str(x.note) ? `: ${str(x.note)}` : ""}`, str(x.acct, 60)); }
  for (const { x, id, date, amt } of costs("pt2_draws")) {
    const acct = str(x.acct, 60), note = str(x.note, 200), bank = acct ? bankFor(acct, banks, set.accounts.Cash ?? "") : set.expenseFrom === "owner" ? "" : set.expenseFrom;
    add({ unit: `draw:${id}`, kind: "expense", label: `Paid to myself${note ? `: ${note}` : ""}, ${date}`, records: [rec(`draw:${id}`, "drawing", date, { amount: fromSen(amt), description: `Paid to myself${note ? `: ${note}` : ""}`, ...(acct ? { acct } : {}) }, { bank_account_id: bank })] });
  }
  const own = costs("pln_tx").filter((c) => isCost(c.x) && c.x.st !== "plan"), twins = twinsOf(own, portal);
  for (const c of own) {
    if (twins.has(c.id)) continue; // the coach portal has it already: once is enough
    const theirs = str(c.x.cat, 60), text = str(c.x.desc, 180) || theirs || "Business cost", word = WORD_TYPE.find(([w]) => w.test(text))?.[1];
    expense(`pexp:${c.id}`, c.date, c.amt, word ?? PLANNER_TYPE[theirs] ?? "Other", `${text} (Planner)`, `Planner: ${text}`);
  }
  return { units, known: new Set(rows.map((r) => `${r.col}/${r.id}`)), late: lessons.filter((l) => l.status === "booked" && !l.void && day(l.date) >= start && day(l.date) < today).length };
}
/** The same rule as Planner (planner/js/rules.js): the tick wins; without one, these words make it a business cost. */
export const COSTWORDS = /\b(tolls?|tol|range fees?|driving range|golf balls?|bola golf|equipment|green ?fees?|golf business|fuel|petrol|diesel|minyak petrol)\b/i;
const isCost = (x: Obj) => x.kind === "exp" && (x.biz === true || (x.biz !== false && COSTWORDS.test(`${str(x.cat, 60)} ${str(x.desc)}`)));
/** Planner category > expense type of the coach portal, so that one Set-up covers both. */
const PLANNER_TYPE: Record<string, string> = { Transport: "Travel", Fuel: "Travel", Tolls: "Travel", "Golf business": "Other", "Food & drinks": "Food", Groceries: "Food", "Phone & internet": "Phone & software", Education: "Training" };
const WORD_TYPE: [RegExp, string][] = [[/range|green ?fee/i, "Range fee"], [/ball|bola|equipment/i, "Balls & gear"], [/\b(tolls?|fuel|petrol|diesel)\b/i, "Travel"]];
interface Cost { id: string; date: string; amt: number }
/** Planner costs that are the same money as a portal expense: the same amount, the same day or else a day apart, one for one. */
function twinsOf(own: Cost[], portal: Cost[]): Set<string> {
  const twins = new Set<string>(), used = new Set<string>(), at = group(own, (c) => `${c.date}|${c.amt}`);
  for (const gaps of [[0], [-1, 1]]) for (const p of portal) for (const g of used.has(p.id) ? [] : gaps) {
    const c = at.get(`${addDays(p.date, g)}|${p.amt}`)?.find((o) => !twins.has(o.id));
    if (c) { twins.add(c.id); used.add(p.id); break; }
  }
  return twins;
}
const clock = (v: unknown) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(str(v, 5)) ? str(v, 5) : "");
const info = (l: Obj, name: string) => ({ time: clock(l.time), mins: String(Math.round(num(l.mins)) || 60), place: str(l.venue, 120), type: lessonKind(name), noshow: l.status === "noshow" });

/** Who is who. People already linked stay linked; a sure match (name and phone) is linked; anything unclear is asked. */
export function planStudents(rows: CoachRow[], state: State, people: Person[], today: string): Unit[] {
  const out: Unit[] = [], here = [...people], live = rows.filter((r) => r.col === "portal_students" && !r.deleted && r.data);
  const busy = new Set(rows.filter((r) => !r.deleted && r.data && (r.col === "portal_packs" || r.col === "portal_lessons")).map((r) => str(r.data!.studentId)));
  for (const r of live) {
    const s = r.data!, key = str(r.id, 80), name = str(s.name, 160), phone = cleanPhone(s.phone), unit = `student:${key}`, was = state.records[unit]; if (!name || (s.inactive && !was && !busy.has(key))) continue;
    const data: Obj = { key, name, phone, since: day(s.since) && day(s.since) <= today ? day(s.since) : "", notes: "" }, base = { unit, kind: "student" as const, label: name, hash: hash([name, phone]), records: [] };
    if (was) { if (was[1] !== base.hash) out.push({ ...base, data }); continue; }
    const m = match({ name, phone }, here), sure = studentFor({ name, phone }, here.filter((p) => p.student)), one = m.kind === "customer" || m.kind === "student" ? m.person.id : sure;
    if (one.startsWith("student:")) continue; // twice in the coach portal, and only just sent: the next run finds the first one here
    if (one) { out.push({ ...base, data: { ...data, customer_id: one } }); continue; }
    if (m.kind === "new") { out.push({ ...base, data }); here.push({ id: unit, name, phone_key: phoneKey(phone), student: true }); continue; }
    const like = m.person!, waits = like.id.startsWith("student:");
    if (waits) continue;
    out.push({ ...base, problem: normal(like.name) === normal(name) ? `${like.name} is already here, with another phone number or none. Is it the same person?` : `${like.name} is already here with the same phone number. Is it the same person?`, data: { ...data, like: like.name, like_id: like.id } });
  }
  return out;
}

/** Until the database knows drawings (coach_state says so), own pay waits in "Please check" with the reason. */
export const waitFor = (units: Unit[], st: State): Unit[] => st.drawings ? units : units.map((u) => (u.unit.startsWith("draw:") && u.records.length ? { ...u, problem: "The database needs its latest update first. After that this comes in by itself." } : u));

export const MANY = 10;
export interface Work { send: Unit[]; held: number }
/**
 * Compares the plan with what is here. Nothing is taken out because a row is simply missing from the answer: only when it is
 * marked as deleted or changed there. More than MANY changes to posted records at once wait for the owner's OK.
 */
export function diff(p: Plan, state: State, all = false): Work {
  const plans = new Map(p.units.map((u) => [u.unit, u])), send: Unit[] = [], undo: Unit[] = [], posted = group(Object.entries(state.records), ([, [unit]]) => unit);
  const rowOf = (ref: string) => { const [k, id, what, id2] = ref.split(":"); return what === "lesson" ? `portal_lessons/${id2}` : k === "pack" ? `portal_packs/${id}` : k === "lesson" ? `portal_lessons/${id}` : k === "pexp" ? `pln_tx/${id}` : k === "draw" ? `pt2_draws/${id}` : `pt2_exps/${id}`; };
  const stale = Object.keys(state.units).filter((u) => /^(pexp|draw):/.test(u) && state.units[u]!.s === "issue");
  for (const unit of new Set([...plans.keys(), ...posted.keys(), ...stale])) {
    if (unit.startsWith("student:") || state.units[unit]?.s === "ignored") continue;
    const u = plans.get(unit) ?? { unit, kind: unit.startsWith("pack:") ? "package" : unit.startsWith("lesson:") ? "lesson" : "expense", label: "", hash: "", records: [] } as Unit;
    if (u.student && !state.records[`student:${u.student}`]) continue; // waits until we know who it is
    const was = state.units[unit]; if (was?.s === "ok" && was.h === u.hash) continue;
    const mine = posted.get(unit) ?? [], gone = mine.filter(([ref, [, h]]) => !u.records.some((r) => r.ref === ref && r.hash === h));
    const lost = gone.filter(([ref]) => !p.known.has(rowOf(ref)));
    if (lost.length) { send.push({ ...u, label: u.label || unit, problem: "A record posted here is no longer in MIY portal, and it was not deleted there. Nothing was changed." }); continue; }
    (gone.some(([ref]) => !ref.endsWith(":size")) ? undo : send).push(u);
  }
  const hold = !all && undo.length > MANY;
  return { send: hold ? send : [...undo, ...send], held: hold ? undo.length : 0 };
}
