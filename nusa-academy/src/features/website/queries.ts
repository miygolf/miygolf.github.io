import "server-only";
import { createClient } from "@/lib/supabase/server";

type Coach = { id: string; display_name: string; title: string | null; bio: string | null; specialties: string[]; photo_path: string | null; show_on_website: boolean };
type Row = { id: string; name: string; show_on_website: boolean };
export type WebsiteLists = {
  coaches: (Coach & { photoUrl: string | null })[];
  programmes: (Row & { default_duration_minutes: number; max_participants: number; category: string })[];
  packages: (Row & { credits: number })[];
  locations: (Row & { city: string; location_operating_hours: { weekday: number }[] })[];
  /** The academy's own words and picture; null until its table exists (migration 20261224000100). */
  content: { faq: { q: string; a: string }[]; photoUrl: string | null } | null;
  error: string | null;
};

/** What can be shown on the website: everything active. Hidden and shown alike. */
export async function websiteLists(): Promise<WebsiteLists> {
  const db = await createClient();
  const [c, p, k, l, w] = await Promise.all([
    db.from("coaches").select("id, display_name, title, bio, specialties, photo_path, show_on_website").eq("is_active", true).order("display_name"),
    db.from("programmes").select("id, name, show_on_website, default_duration_minutes, max_participants, category").eq("is_active", true).order("sort_order").order("name"),
    db.from("packages").select("id, name, show_on_website, credits").eq("is_active", true).order("sort_order").order("price_myr"),
    db.from("locations").select("id, name, show_on_website, city, location_operating_hours(weekday)").eq("is_active", true).order("name"),
    db.from("website_content").select("key, value"),
  ]);
  const saved = new Map((w.data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value]));
  const home = saved.get("home_photo");
  const homeUrl = typeof home === "string" ? ((await db.storage.from("website").createSignedUrl(home, 3600)).data?.signedUrl ?? null) : null;
  const coaches = (c.data ?? []) as Coach[];
  const paths = coaches.flatMap((x) => (x.photo_path ? [x.photo_path] : []));
  const signed = paths.length ? ((await db.storage.from("coach-photos").createSignedUrls(paths, 3600)).data ?? []) : [];
  const url = new Map(signed.map((s) => [s.path, s.signedUrl]));
  return {
    coaches: coaches.map((x) => ({ ...x, photoUrl: (x.photo_path && url.get(x.photo_path)) || null })),
    programmes: (p.data ?? []) as WebsiteLists["programmes"],
    packages: (k.data ?? []) as WebsiteLists["packages"],
    locations: (l.data ?? []) as WebsiteLists["locations"],
    content: w.error ? null : { faq: Array.isArray(saved.get("faq")) ? (saved.get("faq") as { q: string; a: string }[]) : [], photoUrl: homeUrl },
    error: (c.error ?? p.error ?? k.error ?? l.error)?.message ?? null,
  };
}
