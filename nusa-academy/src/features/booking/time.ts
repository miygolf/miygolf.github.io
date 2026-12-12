import { ACADEMY_TIMEZONE } from "@/lib/env";

/** Calendar helpers. Dates are "YYYY-MM-DD" strings in the location's time zone. */

const ymdFmt = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });

export function todayYmd(tz = ACADEMY_TIMEZONE): string {
  return ymdFmt(tz).format(new Date());
}

export function isYmd(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday (same as the database). */
export function weekdayOf(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay();
}

/** Monday of the week that contains ymd. */
export function weekStart(ymd: string): string {
  return addDays(ymd, -((weekdayOf(ymd) + 6) % 7));
}

/** Minutes the zone is ahead of UTC at that instant. */
function offsetMinutes(tz: string, at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** "2027-01-04" + "09:30" in a time zone → ISO instant. */
export function zonedIso(ymd: string, hm: string, tz = ACADEMY_TIMEZONE): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const [h, mi] = hm.split(":").map(Number);
  const guess = Date.UTC(y!, m! - 1, d!, h!, mi!);
  const first = guess - offsetMinutes(tz, new Date(guess)) * 60000;
  const second = guess - offsetMinutes(tz, new Date(first)) * 60000;
  return new Date(second).toISOString();
}

export function ymdOf(iso: string, tz = ACADEMY_TIMEZONE): string {
  return ymdFmt(tz).format(new Date(iso));
}

export function timeOf(iso: string, tz = ACADEMY_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** "Mon, 4 Jan" */
export function dayLabel(ymd: string, opts: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat("en-MY", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", ...opts }).format(
    new Date(`${ymd}T00:00:00Z`),
  );
}

/** "09:00–10:00" */
export function timeRange(startIso: string, endIso: string, tz = ACADEMY_TIMEZONE): string {
  return `${timeOf(startIso, tz)}–${timeOf(endIso, tz)}`;
}
