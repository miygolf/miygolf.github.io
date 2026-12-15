import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Reads coaches' TidyCal bookings and brings pack lessons into the app, so each
 * booking holds one lesson of the student's pack and uses it once the lesson
 * has ended (see supabase/migrations/20261217000100_tidycal_link.sql).
 *
 * The database hands out only links that are due (not read in the last
 * `maxAgeMinutes`) and marks them as being read, so many page views at once
 * read each TidyCal account once. This never throws: the app works as before
 * if TidyCal cannot be reached, and the coach sees the error in My account.
 */

const API = "https://tidycal.com/api";
const PAGE_LIMIT = 10; // 10 × 100 bookings per read is plenty for one coach

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;
type Due = { coach_id: string; api_key: string; since: string };
export type TidyCalSummary = { booked: number; cancelled: number; moved: number; used: number; needs_you: number };
export type TidyCalResult = { coachId: string; ok: boolean; summary?: TidyCalSummary; error?: string };

/** End-to-end tests only (never on Vercel): send requests to a local mock TidyCal, e.g. TIDYCAL_TEST_ORIGIN=http://127.0.0.1:4747 */
function base(): string {
  const origin = process.env.VERCEL ? "" : (process.env.TIDYCAL_TEST_ORIGIN ?? "");
  return /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ? `${origin}/api` : API;
}

async function get(path: string, key: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(`${base()}${path}`, {
    signal,
    cache: "no-store",
    redirect: "error",
    headers: { authorization: `Bearer ${key}`, accept: "application/json", "user-agent": "NUSA-Golf-Academy-TidyCal/1.0" },
  });
  if (res.status === 401 || res.status === 403)
    throw new Error("TidyCal did not accept the API key (it may have been deleted). Make a new key in TidyCal and paste it here.");
  if (res.status === 429) throw new Error("TidyCal asked us to slow down. We will try again shortly.");
  if (!res.ok) throw new Error(`TidyCal answered ${res.status}. We will try again shortly.`);
  return res.json();
}

const list = (body: unknown): Record<string, unknown>[] => {
  const data = (body as { data?: unknown })?.data ?? body;
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
};
const lastPage = (body: unknown): number => Number((body as { meta?: { last_page?: number } })?.meta?.last_page ?? 1) || 1;

/** Only what the database needs from each booking: never answers to booking questions. */
function slim(b: Record<string, unknown>) {
  const contact = (b.contact ?? {}) as Record<string, unknown>;
  return {
    id: b.id,
    booking_type_id: b.booking_type_id,
    starts_at: b.starts_at,
    ends_at: b.ends_at,
    cancelled_at: b.cancelled_at ?? null,
    contact: { email: typeof contact.email === "string" ? contact.email : "" },
    contact_name: typeof b.contact_name === "string" ? b.contact_name : typeof contact.name === "string" ? contact.name : null,
  };
}

async function syncOne(admin: Admin, due: Due, timeoutMs: number): Promise<TidyCalResult> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const [me, types] = await Promise.all([get("/me", due.api_key, signal), get("/booking-types?per_page=50", due.api_key, signal)]);
    const account = ((me as { data?: unknown })?.data ?? me) as Record<string, unknown>;
    const { data: stillLinked, error: storeError } = await admin.rpc("tidycal_store_account", {
      p_coach_id: due.coach_id,
      p_api_key: due.api_key,
      p_account: { name: account?.name ?? null, email: account?.email ?? null },
      // Own pages only: team pages (another academy's) are never offered.
      p_booking_types: list(types)
        .filter((t) => t.team_id == null)
        .map((t) => ({ id: t.id, title: t.title, duration_minutes: t.duration_minutes, disabled_at: t.disabled_at ?? null })),
      p_error: null,
    });
    if (storeError) throw new Error(`Could not save the TidyCal account: ${storeError.message}`);
    if (stillLinked === false) return { coachId: due.coach_id, ok: true };

    // From the moment the link was made (lessons before were counted by hand) to 90 days ahead.
    const from = new Date(Math.max(new Date(due.since).getTime(), Date.now() - 14 * 86_400_000));
    const to = new Date(Date.now() + 90 * 86_400_000);
    const items: ReturnType<typeof slim>[] = [];
    for (let page = 1; page <= PAGE_LIMIT; page++) {
      const q = new URLSearchParams({ starts_at: from.toISOString(), ends_at: to.toISOString(), per_page: "100", page: String(page) });
      const body = await get(`/bookings?${q}`, due.api_key, signal);
      items.push(...list(body).map(slim));
      if (page >= lastPage(body)) break;
    }
    const { data, error } = await admin.rpc("tidycal_apply", { p_coach_id: due.coach_id, p_api_key: due.api_key, p_items: items });
    if (error) throw new Error(`Could not bring in the bookings: ${error.message}`);
    return { coachId: due.coach_id, ok: true, summary: data as TidyCalSummary };
  } catch (e) {
    const message =
      e instanceof Error
        ? e.name === "TimeoutError" || e.name === "AbortError"
          ? "TidyCal took too long to answer. We will try again shortly."
          : e.message
        : "TidyCal could not be read.";
    await admin.rpc("tidycal_store_account", {
      p_coach_id: due.coach_id,
      p_api_key: due.api_key,
      p_account: null,
      p_booking_types: null,
      p_error: message,
    });
    return { coachId: due.coach_id, ok: false, error: message };
  }
}

/** Reads the TidyCal links that are due: all coaches (null) or the ones given. */
export async function refreshTidyCal(
  coachIds: string[] | null,
  opts: { maxAgeMinutes: number; timeoutMs: number; limit?: number },
): Promise<TidyCalResult[]> {
  try {
    const admin = createAdminClient();
    if (!admin) return [];
    const { data, error } = await admin.rpc("tidycal_links_due", { p_max_age_minutes: opts.maxAgeMinutes, p_coach_ids: coachIds });
    if (error || !Array.isArray(data)) return [];
    const due = (data as Due[]).slice(0, opts.limit ?? 50);
    return await Promise.all(due.map((d) => syncOne(admin, d, opts.timeoutMs)));
  } catch {
    return [];
  }
}
