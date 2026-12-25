// The business runs on Malaysian time. Dates are plain "YYYY-MM-DD" strings.
export const TZ = "Asia/Kuala_Lumpur";
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
export const today = (now = new Date()) => ymd.format(now);
const at = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(new Date(at(d).getTime() + n * 86400000));
export const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
export const addMonths = (d: string, n: number) => { const x = at(monthStart(d)); x.setUTCMonth(x.getUTCMonth() + n); return iso(x); };
/** The last day of the month a date is in. */
export const monthEnd = (d: string) => addDays(addMonths(d, 1), -1);
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(at(v).getTime()) && iso(at(v)) === v;

export const PERIODS = [["today", "Today"], ["yesterday", "Yesterday"], ["week", "This week"], ["month", "This month"], ["last_month", "Previous month"], ["quarter", "This quarter"], ["year", "This year"], ["custom", "Custom dates"]] as const;
export type Period = (typeof PERIODS)[number][0];

/** Start and end of a named period. "This year" follows the financial year of the business. */
export function period(p: string | undefined, from?: string, to?: string, fyMonth = 1, now = today()): { period: Period; from: string; to: string } {
  const weekday = (at(now).getUTCDay() + 6) % 7; // Monday = 0
  const m = monthStart(now);
  switch (p) {
    case "today": return { period: p, from: now, to: now };
    case "yesterday": return { period: p, from: addDays(now, -1), to: addDays(now, -1) };
    case "week": return { period: p, from: addDays(now, -weekday), to: now };
    case "last_month": return { period: p, from: addMonths(m, -1), to: addDays(m, -1) };
    case "quarter": return { period: p, from: addMonths(m, -((Number(now.slice(5, 7)) - 1) % 3)), to: now };
    case "year": { const s = `${now.slice(0, 4)}-${String(fyMonth).padStart(2, "0")}-01`; return { period: p, from: s <= now ? s : addMonths(s, -12), to: now }; }
    case "custom": if (isDate(from) && isDate(to)) return { period: p, from: from <= to ? from : to, to: from <= to ? to : from };
  }
  return { period: "month", from: m, to: now };
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-12-24 -> "24 Dec 2026" */
export const day = (d: string | null | undefined) => (d && d.length >= 10 ? `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : "-");
export const monthName = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const dt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
export const dateTime = (v: string | null | undefined) => (v ? dt.format(new Date(v)).replace(",", "").replace("Sept", "Sep") : "-");
/** Value of an <input type="datetime-local"> (Malaysian wall clock, UTC+8 all year) -> ISO timestamp. */
export const localToIso = (v: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? new Date(`${v.slice(0, 16)}:00+08:00`).toISOString() : "");
export const isoToLocal = (v: string) => new Date(new Date(v).getTime() + 8 * 3600000).toISOString().slice(0, 16);

/** The current hour, ready for a date-and-time box. */
export const thisHour = () => `${isoToLocal(new Date().toISOString()).slice(0, 13)}:00`;
