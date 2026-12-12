import { clsx, type ClassValue } from "clsx";
import { ACADEMY_TIMEZONE } from "./env";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

const myr = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });
export function formatMYR(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") return "—";
  return myr.format(Number(value));
}

export function formatDateTime(value: string | Date, opts: Intl.DateTimeFormatOptions = {}) {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: ACADEMY_TIMEZONE,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    ...opts,
  }).format(new Date(value));
}

export function formatDate(value: string | Date) {
  return new Intl.DateTimeFormat("en-MY", { timeZone: ACADEMY_TIMEZONE, day: "numeric", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "N";
}

/** Start and end of "today" in the academy time zone, as ISO strings. */
export function academyDayRange(date = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: ACADEMY_TIMEZONE }).format(date); // YYYY-MM-DD
  const start = new Date(`${ymd}T00:00:00+08:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), end: end.toISOString(), ymd };
}
