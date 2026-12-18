import { APP_TIMEZONE } from "@/lib/env";

/** Timestamps are stored as UTC (timestamptz) and always displayed in Asia/Kuala_Lumpur. */
export function formatDateTime(value: string | Date, opts: Intl.DateTimeFormatOptions = {}) {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: APP_TIMEZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...opts,
  }).format(typeof value === "string" ? new Date(value) : value);
}

export function formatDate(value: string | Date) {
  return formatDateTime(value, { hour: undefined, minute: undefined });
}

/** Today's calendar date in the app time zone, as YYYY-MM-DD. */
export function localToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** First day of the current month in the app time zone, as YYYY-MM-DD. */
export function localMonthStart(now: Date = new Date()): string {
  return `${localToday(now).slice(0, 7)}-01`;
}

// ---------------------------------------------------------------- calendar-date helpers
// "Dates" below are plain YYYY-MM-DD strings meaning a calendar day in the app time zone.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDateString = (v: unknown): v is string => typeof v === "string" && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** Calendar arithmetic on date strings (no time zone involved, so no DST surprises). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** 0 = Sunday ... 6 = Saturday, matching availability_rules.weekday. */
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
/** The Monday on or before the date. */
export const weekStart = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));

function offsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60_000);
}

/** The instant at which the wall clock in `timeZone` reads `date` `time` (HH:MM). */
export function zonedToUtc(date: string, time = "00:00", timeZone: string = APP_TIMEZONE): Date {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const [y = 1970, mo = 1, d = 1] = date.split("-").map(Number);
  const naive = Date.UTC(y, mo - 1, d, h, m);
  let ms = naive - offsetMinutes(naive, timeZone) * 60_000;
  ms = naive - offsetMinutes(ms, timeZone) * 60_000; // second pass settles zones with DST
  return new Date(ms);
}

/** The calendar day (in the app time zone) an instant falls on. */
export const dayOf = (value: string | Date): string => localToday(typeof value === "string" ? new Date(value) : value);

export const formatTime = (value: string | Date) => formatDateTime(value, { day: undefined, month: undefined, year: undefined });

export function formatDayLabel(date: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat("en-MY", { timeZone: "UTC", ...opts }).format(new Date(`${date}T00:00:00Z`));
}
