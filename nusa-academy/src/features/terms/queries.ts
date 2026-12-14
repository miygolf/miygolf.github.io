import "server-only";
import { academyName } from "@/lib/academy";
import { createClient } from "@/lib/supabase/server";
import { fillTerms, type TermsValues } from "./render";

export type TermsVersion = { id: string; version: number; body: string; published_at: string };
export type Terms = TermsVersion & { text: string; values: TermsValues };

/** The settings the terms text quotes. */
export const TERMS_SETTING_KEYS = [
  "booking.cancel_window_hours",
  "booking.reschedule_window_hours",
  "booking.late_cancel_fee_percent",
  "credits.deduct_on_late_cancel",
  "credits.deduct_on_no_show",
];

/** The values the terms text refers to, from the academy's settings. */
export async function termsValues(): Promise<TermsValues> {
  const supabase = await createClient();
  const [{ data }, academy] = await Promise.all([supabase.from("system_settings").select("key, value").in("key", TERMS_SETTING_KEYS), academyName()]);
  const get = (k: string) => data?.find((r) => r.key === k)?.value;
  const num = (k: string, d: number) => (typeof get(k) === "number" ? (get(k) as number) : d);
  const yes = (k: string) => get(k) !== false;
  return {
    academy,
    cancel_window_hours: num("booking.cancel_window_hours", 24),
    reschedule_window_hours: num("booking.reschedule_window_hours", 24),
    late_fee_percent: num("booking.late_cancel_fee_percent", 50),
    package_late_cancel: yes("credits.deduct_on_late_cancel") ? "one lesson credit is used." : "no credit is used.",
    package_no_show: yes("credits.deduct_on_no_show") ? "one lesson credit is used." : "no credit is used.",
  };
}

/** The current terms (or one earlier version), filled in. Null when signed out or none exist. */
export async function getTerms(version?: number): Promise<Terms | null> {
  const supabase = await createClient();
  let q = supabase.from("terms_versions").select("id, version, body, published_at");
  q = version ? q.eq("version", version) : q.order("version", { ascending: false }).limit(1);
  const { data } = await q.maybeSingle();
  if (!data) return null;
  const values = await termsValues();
  return { ...(data as TermsVersion), values, text: fillTerms(data.body as string, values) };
}

/** Only the id and number of the current version (for the "I agree" tick). */
export async function currentTermsRef(): Promise<{ id: string; version: number } | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("terms_versions").select("id, version").order("version", { ascending: false }).limit(1).maybeSingle();
  return data ?? null;
}

export async function listTermsVersions() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("terms_versions")
    .select("id, version, published_at, profiles!terms_versions_published_by_fkey(full_name)")
    .order("version", { ascending: false })
    .limit(50);
  return (data ?? []) as unknown as { id: string; version: number; published_at: string; profiles: { full_name: string | null } | null }[];
}
