import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { readBusy, type BusyStats } from "./busy-parse";

/**
 * Reads coaches' own calendars (private iCal addresses) and stores their busy
 * times, so no one can book a coach when they are busy elsewhere.
 *
 * The database hands out only calendars that are due (not read in the last
 * `maxAgeMinutes`) and marks them as being read, so many page views at once
 * fetch each calendar once. A failed read keeps the last busy times.
 * This never throws: booking still works (on the last known busy times) if a
 * calendar cannot be read.
 */

const ALLOWED_HOST = /^(calendar\.google\.com|outlook\.live\.com|outlook\.office365\.com|outlook\.office\.com|p[0-9]{1,3}-caldav\.icloud\.com)$/i;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 4;

function allowedUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.username || u.password) return null;
    return u.protocol === "https:" && !u.port && ALLOWED_HOST.test(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

/**
 * End-to-end tests only (never on Vercel): send requests for allowed hosts to a
 * local mock calendar server instead, e.g. BUSY_CALENDAR_TEST_ORIGIN=http://127.0.0.1:4646
 */
function target(u: URL): URL {
  const origin = process.env.VERCEL ? "" : (process.env.BUSY_CALENDAR_TEST_ORIGIN ?? "");
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) return u;
  return new URL(u.pathname + u.search, origin);
}

/** Fetches the calendar: allowed hosts only (each redirect checked again), time and size limits. */
async function fetchCalendar(raw: string, timeoutMs: number): Promise<string> {
  let url = allowedUrl(raw);
  if (!url) throw new Error("This calendar address is not allowed.");
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res: Response = await fetch(target(url), {
      redirect: "manual",
      signal,
      cache: "no-store",
      headers: { accept: "text/calendar, */*;q=0.5", "user-agent": "NUSA-Golf-Academy-Busy-Times/1.0" },
    });
    if (res.status >= 300 && res.status < 400) {
      const next: string | null = res.headers.get("location");
      await res.body?.cancel();
      url = next ? allowedUrl(new URL(next, url).toString()) : null;
      if (!url) throw new Error("The calendar address sent us somewhere else.");
      continue;
    }
    if (res.status === 404 || res.status === 401 || res.status === 403)
      throw new Error("The calendar address no longer works (it may have been reset). Paste the new secret address.");
    if (!res.ok) throw new Error(`The calendar service answered ${res.status}. We will try again shortly.`);
    if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("The calendar is too large to read.");
    const reader = res.body?.getReader();
    if (!reader) return "";
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new Error("The calendar is too large to read.");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new Error("The calendar address redirects too many times.");
}

/** Google's secret address names the calendar's owner: …/calendar/ical/<email>/private-…/basic.ics */
function ownerFromUrl(raw: string): string[] {
  const m = /\/calendar\/ical\/([^/]+)\//.exec(raw);
  if (!m) return [];
  try {
    const email = decodeURIComponent(m[1] ?? "");
    return email.includes("@") ? [email] : [];
  } catch {
    return [];
  }
}

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;
type Due = { coach_id: string; url: string; timezone: string; advance_days: number };
export type BusyResult = { coachId: string; ok: boolean; count: number; error?: string; stats?: BusyStats };

/** Reads one calendar now and stores what it shows. */
async function syncOne(admin: Admin, due: Due, timeoutMs: number): Promise<BusyResult> {
  try {
    if (/^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/]+\/public\//i.test(due.url))
      throw new Error(
        "This is Google's Public address, which shows nothing unless the calendar is public. Copy the Secret address in iCal format (just below it).",
      );
    const text = await fetchCalendar(due.url, timeoutMs);
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("That address did not return a calendar. Check you copied the iCal address.");
    const now = Date.now();
    const { blocks, stats } = readBusy(text, {
      from: new Date(now - 86_400_000),
      to: new Date(now + (due.advance_days + 2) * 86_400_000),
      fallbackTz: due.timezone,
      ownerEmails: ownerFromUrl(due.url),
    });
    const { error } = await admin.rpc("store_busy_blocks", { p_coach_id: due.coach_id, p_url: due.url, p_blocks: blocks, p_error: null });
    if (error) throw new Error(`Could not save busy times: ${error.message}`);
    return { coachId: due.coach_id, ok: true, count: blocks.length, stats };
  } catch (e) {
    const message =
      e instanceof Error
        ? e.name === "TimeoutError" || e.name === "AbortError"
          ? "The calendar took too long to answer. We will try again shortly."
          : e.message
        : "Could not read the calendar.";
    await admin.rpc("store_busy_blocks", { p_coach_id: due.coach_id, p_url: due.url, p_blocks: null, p_error: message });
    return { coachId: due.coach_id, ok: false, count: 0, error: message };
  }
}

/**
 * Refreshes busy times for these coaches (all coaches when omitted) whose
 * calendar was not read in the last `maxAgeMinutes`. Waits at most about
 * `timeoutMs` per calendar; calendars are read in parallel.
 */
export async function refreshBusyTimes(
  coachIds: string[] | null,
  opts: { maxAgeMinutes: number; timeoutMs?: number; limit?: number },
): Promise<BusyResult[]> {
  if (coachIds && coachIds.length === 0) return [];
  try {
    const admin = createAdminClient();
    if (!admin) return [];
    const { data, error } = await admin.rpc("busy_calendars_due", {
      p_max_age_minutes: opts.maxAgeMinutes,
      p_coach_ids: coachIds,
    });
    if (error || !data?.length) return [];
    const due = (data as Due[]).slice(0, opts.limit ?? 50);
    return await Promise.all(due.map((d) => syncOne(admin, d, opts.timeoutMs ?? 8000)));
  } catch (e) {
    console.error("busy calendar refresh failed", e);
    return [];
  }
}
