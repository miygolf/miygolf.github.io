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
