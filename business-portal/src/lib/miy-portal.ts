/**
 * Reads a backup file of the MIY coach portal (miygolf.github.io/portal, Settings > Backup & restore).
 * It runs on the phone: the file itself is never uploaded. The rules for "left", "paid" and "owed" are the ones the
 * MIY portal uses, so both show the same figures. All money is counted in whole sen.
 */
import { isDate } from "./dates";

export interface PortalStudent { key: string; name: string; phone: string; since: string; notes: string; phoneNote: string; last: string; outsource: boolean }
export interface PortalPackage { key: string; name: string; lessons: number; price: number; days: number | null; type: string; onSale: boolean }
/** left/value/paidAhead/toPay are about lessons NOT given yet; owed is for lessons already given. */
export interface OpeningLine { what: string; date: string; left: number; of: number; value: number; paidAhead: number; toPay: number; owed: number; over: number; expired: boolean }
export interface Opening { key: string; name: string; lines: OpeningLine[] }
export interface PortalFile { savedOn: string; students: PortalStudent[]; packages: PortalPackage[]; opening: Opening[]; pastBooked: number }
export interface Person { id: string; name: string; phone_key: string | null; student: boolean }

type Obj = Record<string, unknown>;
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === "object" && !Array.isArray(x)) : []);
const str = (v: unknown, max = 200) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, max).trim() : "");
const long = (v: unknown) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, 3000) : "");
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const sen = (v: unknown) => Math.round(num(v) * 100);
const day = (v: unknown) => { const s = str(v, 10); return isDate(s) ? s : ""; };
const sum = (xs: Obj[], f: (x: Obj) => number) => xs.reduce((t, x) => t + f(x), 0);
const one = (n: number) => Math.round(n * 10) / 10;

export const normal = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
/** The same rule as the database: the last 9 digits decide whether two numbers are the same. */
export const phoneKey = (phone: string) => phone.replace(/\D/g, "").slice(-9) || null;
/** A number the database accepts, or "" when it is not one (two numbers in one box, a name, ...). */
export function cleanPhone(v: unknown): string {
  const p = str(v, 60).replace(/[^0-9+() -]/g, " ").replace(/\s+/g, " ").trim(), n = p.replace(/\D/g, "").length;
  return n >= 7 && n <= 15 && p.length <= 25 ? p : "";
}
const lessonKind = (name: string) => (/\b18\b.*hole/i.test(name) ? "on_course_18" : /\b9\b.*hole|on.?course|playing/i.test(name) ? "on_course_9" : /group/i.test(name) ? "group" : /clinic|programme|program|camp/i.test(name) ? "programme" : "private");

export function readPortal(text: string, now: string): { file: PortalFile } | { error: string } {
  let v: Obj;
  try { v = JSON.parse(text) as Obj; } catch { return { error: "This is not a backup file. In MIY portal: Settings > Backup & restore > Save backup file." }; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { error: "This is not a MIY portal backup file." };
  if (v.app === "miy-outsource") return { error: "This is a backup of MIY Outsource. Choose the one from MIY portal: its name starts with miy-portal-backup." };
  if (!Array.isArray(v.students) || !Array.isArray(v.lessons)) return { error: "This is not a MIY portal backup file. Its name starts with miy-portal-backup." };
  const lessons = list(v.lessons), packs = list(v.packs), at = num(v.backupAt);
  const given = (l: Obj) => l.status === "done" || l.status === "noshow", units = (l: Obj) => Math.max(num(l.units) || 1, 0.5), mine = (id: string) => lessons.filter((l) => str(l.studentId) === id);

  const students: PortalStudent[] = [], opening: Opening[] = [], used = new Set<string>();
  for (const s of list(v.students)) {
    const key = str(s.id), name = str(s.name, 160); if (!key || !name || used.has(key)) continue; used.add(key);
    const phone = cleanPhone(s.phone), raw = str(s.phone, 60), ls = mine(key), since = day(s.since);
    students.push({ key, name, phone, since: since && since <= now ? since : "", notes: long(s.notes), phoneNote: raw && !phone ? `Phone as written in MIY portal: ${raw}` : "", last: ls.filter(given).map((l) => day(l.date)).sort().at(-1) ?? "", outsource: s.fromOutsource === true });

    const lines: OpeningLine[] = [];
    for (const p of packs.filter((x) => str(x.studentId) === key && !x.void)) {
      const end = p.end && typeof p.end === "object" ? (p.end as Obj) : null, base = num(p.size), of = one(base + sum(list(p.adj), (x) => num(x.n)));
      const taught = one(sum(lessons.filter((l) => l.packId === p.id && given(l)), units)), left = end ? 0 : Math.max(one(of - taught), 0);
      const price = end ? sen(end.price) : sen(p.price), paid = sum(list(p.pays), (x) => sen(x.amt)) - sum(list(p.refs), (x) => sen(x.amt));
      const earned = left ? Math.min(base > 0 ? Math.round((price / base) * taught) : 0, price) : price, value = price - earned, paidAhead = Math.min(Math.max(paid - earned, 0), value);
      const line = { what: str(p.name) || "Package", date: day(p.date), left, of, value, paidAhead, toPay: value - paidAhead, owed: Math.max(earned - paid, 0), over: Math.max(paid - price, 0), expired: left > 0 && !!day(p.expires) && day(p.expires) < now };
      if (line.left || line.owed || line.over) lines.push(line);
    }
    for (const l of ls) {
      const fee = sen(l.fee), date = day(l.date); if (l.packId || l.void || l.status === "cancelled" || fee <= 0) continue;
      const what = str(l.itemName) || "Single lesson", none = { left: 0, of: 1, value: 0, paidAhead: 0, toPay: 0, owed: 0, over: 0, expired: false };
      if (l.paidOn && !given(l)) lines.push({ ...none, what, date, left: 1, value: fee, paidAhead: fee });
      else if (!l.paidOn && (given(l) || (date && date < now))) lines.push({ ...none, what, date, owed: fee });
    }
    if (lines.length) opening.push({ key, name, lines: lines.sort((a, b) => a.date.localeCompare(b.date)) });
  }

  const packages: PortalPackage[] = [], names = new Set<string>();
  for (const c of list(v.cat)) {
    const name = str(c.name, 120), n = normal(name); if (!name || names.has(n)) continue; names.add(n);
    const months = Math.round(num(c.months));
    packages.push({ key: str(c.id) || n, name, lessons: Math.min(Math.max(Math.round(num(c.size)), 1), 200), price: Math.max(sen(c.price), 0), days: months > 0 ? Math.min(Math.round(months * 30.4375), 1825) : null, type: lessonKind(name), onSale: c.on !== false && !(day(c.until) && day(c.until) < now) });
  }
  const by = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  return { file: { savedOn: at > 0 ? new Date(at + 8 * 3600e3).toISOString().slice(0, 10) : "", students: students.sort(by), packages, opening: opening.sort(by), pastBooked: lessons.filter((l) => l.status === "booked" && !l.void && day(l.date) && day(l.date) < now).length } };
}

/** What adding this student would do, given the people already here. */
export type Match = { kind: "student" | "customer"; person: Person } | { kind: "same_name" | "phone_taken"; person: Person } | { kind: "new"; person?: undefined };
export function match(s: { name: string; phone: string }, people: Person[]): Match {
  const n = normal(s.name), k = phoneKey(s.phone), named = people.filter((p) => normal(p.name) === n), same = k ? named.find((p) => p.phone_key === k) : undefined;
  if (same) return { kind: same.student ? "student" : "customer", person: same };
  if (named[0]) return { kind: "same_name", person: named[0] };
  const other = k ? people.find((p) => p.phone_key === k) : undefined;
  return other ? { kind: "phone_taken", person: other } : { kind: "new" };
}
export const sameName = (name: string, people: Person[]) => people.filter((p) => normal(p.name) === normal(name)).length;
export function totals(o: Opening[]) {
  const t = { students: o.length, left: 0, paidAhead: 0, toPay: 0, owed: 0, expired: 0 };
  for (const l of o.flatMap((x) => x.lines)) { t.owed += l.owed; if (l.expired) t.expired++; else { t.left = one(t.left + l.left); t.paidAhead += l.paidAhead; t.toPay += l.toPay; } }
  return t;
}
