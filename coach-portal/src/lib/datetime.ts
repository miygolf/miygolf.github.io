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
