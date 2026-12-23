import "server-only";
import { unstable_cache } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { connection } from "next/server";
import { addDays, todayYmd } from "@/features/booking/time";
import { BRAND } from "@/lib/brand";
import { refreshBusyTimes } from "@/lib/calendar/busy-sync";
import { DEMO_MODE } from "@/lib/demo";
import { isSupabaseConfigured } from "@/lib/env";
import { slugify } from "@/lib/forms";
import { createAdminClient } from "@/lib/supabase/admin";
import { addressLines, isBundle } from "./format";
import { SITE_TAG } from "./tag";

/**
 * Everything the public website shows. Visitors are signed out, so this reads
 * with the server-only client and picks each column by hand: only rows switched
 * on for the website, and never a coach's email or phone, a student, or a booking.
 * Cached for 5 minutes and refreshed at once when staff save a change.
 */

export type SiteLocation = {
  id: string; name: string; slug: string; description: string | null; timezone: string;
  address: string[]; city: string; state: string; postcode: string | null; line1: string;
  phone: string | null; whatsapp: string | null; mapUrl: string; lat: number | null; lng: number | null;
  /** When lessons can be booked here (not the venue's own opening hours). Empty: no online booking yet. */
  hours: { weekday: number; opens: string; closes: string }[];
  facilities: { name: string; type: string }[];
};
export type SiteProgramme = {
  id: string; name: string; slug: string; description: string | null; category: string; audience: string;
  stage: string | null; minutes: number; max: number; locationIds: string[]; price: PriceRange;
  /** Price without any coach's own price (the lowest of its places). */
  normalPrice: number | null;
};
export type SitePackage = {
  id: string; name: string; description: string | null; audience: string; credits: number; validityDays: number;
  programmes: string[]; locations: string[]; coaches: string[]; price: PriceRange; perCoach: boolean;
};
export type SiteCoach = {
  id: string; name: string; slug: string; title: string | null; bio: string | null; specialties: string[];
  certifications: string | null; photo: string | null; locationIds: string[]; prices: Record<string, number>;
};
export type PriceRange = { from: number; to: number } | null;
export type SiteSettings = {
  whatsapp: string | null; email: string | null; social: { label: string; url: string }[];
  cancelHours: number; rescheduleHours: number; leadHours: number; advanceDays: number; lateFeePercent: number; lateUsesCredit: boolean; payWithinMinutes: number; payMethods: string[];
};
export type Site = {
  settings: SiteSettings; faq: { q: string; a: string }[]; homePhoto: string | null; locations: SiteLocation[]; programmes: SiteProgramme[]; packages: SitePackage[]; coaches: SiteCoach[];
};

const range = (values: (number | null | undefined)[]): PriceRange => {
  const v = values.filter((x): x is number => x !== null && x !== undefined).map(Number);
  return v.length ? { from: Math.min(...v), to: Math.max(...v) } : null;
};

/** The database could not answer: thrown (never cached), so the next visitor tries again. */
function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error || r.data === null) throw new Error(r.error?.message ?? "no data");
  return r.data;
}

async function load(): Promise<Site | null> {
  const db = createAdminClient();
  if (!db) return null;
  const [settingRows, locationRows, programmeRows, packageRows, coachRows, coachPriceRows, packagePriceRows, payRows, contentRows] = await Promise.all([
    db.from("system_settings").select("key, value").or("key.like.website.%,key.like.booking.%,key.like.credits.%"),
    db.from("locations")
      .select("id, name, slug, description, address_line1, address_line2, postcode, city, state, latitude, longitude, phone, whatsapp, timezone, location_operating_hours(weekday, opens_at, closes_at), location_facilities(name, facility_type, is_active)")
      .eq("is_active", true).eq("show_on_website", true).order("name"),
    db.from("programmes")
      .select("id, name, slug, description, category, audience, nusa_focus, default_duration_minutes, max_participants, base_price_myr, programme_locations(location_id, price_myr, is_active)")
      .eq("is_active", true).eq("show_on_website", true).order("sort_order").order("name"),
    db.from("packages")
      .select("id, name, description, audience, price_myr, credits, validity_days, sale_ends_on, price_per_coach, package_programmes(programmes(name)), package_locations(locations(name)), package_coaches(coach_id, coaches(display_name, show_on_website, is_active))")
      .eq("is_active", true).eq("show_on_website", true).order("sort_order").order("price_myr"),
    db.from("coaches")
      .select("id, display_name, title, bio, photo_path, specialties, certifications, coach_locations(location_id, is_primary)")
      .eq("is_active", true).eq("show_on_website", true).order("display_name"),
    db.from("coach_prices").select("coach_id, programme_id, price_myr"),
    db.rpc("website_package_prices"),
    // Names only: account numbers are for signed-in people who are paying.
    db.from("payment_methods").select("name").eq("is_active", true).eq("is_online", false).neq("key", "other").order("sort_order"),
    db.from("website_content").select("key, value"),
  ]);

  const settings = new Map((must(settingRows) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
  if (settings.get("website.published") !== true) return null;
  const showPrices = settings.get("website.show_prices") !== false;
  const str = (k: string) => (typeof settings.get(k) === "string" && settings.get(k) !== "" ? (settings.get(k) as string) : null);
  const num = (k: string, d: number) => (typeof settings.get(k) === "number" ? (settings.get(k) as number) : d);

  type L = {
    id: string; name: string; slug: string; description: string | null; address_line1: string; address_line2: string | null; postcode: string | null;
    city: string; state: string; latitude: number | null; longitude: number | null; phone: string | null; whatsapp: string | null; timezone: string;
    location_operating_hours: { weekday: number; opens_at: string; closes_at: string }[]; location_facilities: { name: string; facility_type: string; is_active: boolean }[];
  };
  const locations: SiteLocation[] = (must(locationRows) as unknown as L[]).map((l) => {
    const address = addressLines({ line1: l.address_line1, line2: l.address_line2, postcode: l.postcode, city: l.city, state: l.state });
    const q = l.latitude !== null && l.longitude !== null ? `${l.latitude},${l.longitude}` : `${l.name}, ${address.join(", ")}`;
    return {
      id: l.id, name: l.name, slug: l.slug, description: l.description, timezone: l.timezone, address, line1: address[0]!, city: l.city, state: l.state, postcode: l.postcode,
      phone: l.phone, whatsapp: l.whatsapp?.replace(/^\+/, "") ?? null, lat: l.latitude, lng: l.longitude,
      mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
      hours: l.location_operating_hours
        .map((h) => ({ weekday: h.weekday, opens: h.opens_at.slice(0, 5), closes: h.closes_at.slice(0, 5) }))
        .sort((a, b) => a.opens.localeCompare(b.opens)),
      facilities: l.location_facilities.filter((f) => f.is_active).map((f) => ({ name: f.name, type: f.facility_type })),
    };
  });
  const locationIds = new Set(locations.map((l) => l.id));

  type C = {
    id: string; display_name: string; title: string | null; bio: string | null; photo_path: string | null; specialties: string[]; certifications: string | null;
    coach_locations: { location_id: string; is_primary: boolean }[];
  };
  const coachPrices = must(coachPriceRows) as { coach_id: string; programme_id: string; price_myr: number }[];
  const taken = new Set<string>();
  const coaches: SiteCoach[] = (must(coachRows) as unknown as C[]).map((c) => {
    let slug = slugify(c.display_name) || c.id;
    if (taken.has(slug)) slug = `${slug}-${c.id.slice(0, 4)}`;
    taken.add(slug);
    return {
      id: c.id, name: c.display_name, slug, title: c.title, bio: c.bio, specialties: c.specialties, certifications: c.certifications,
      // The file name changes with every upload, so it doubles as the version.
      photo: c.photo_path ? `/coach-photo/${c.id}?v=${encodeURIComponent(c.photo_path.split("/")[1] ?? "")}` : null,
      locationIds: c.coach_locations.sort((a, b) => Number(b.is_primary) - Number(a.is_primary)).map((x) => x.location_id).filter((id) => locationIds.has(id)),
      prices: showPrices ? Object.fromEntries(coachPrices.filter((p) => p.coach_id === c.id).map((p) => [p.programme_id, Number(p.price_myr)])) : {},
    };
  });

  type P = {
    id: string; name: string; slug: string; description: string | null; category: string; audience: string; nusa_focus: string | null; default_duration_minutes: number;
    max_participants: number; base_price_myr: number | null; programme_locations: { location_id: string; price_myr: number | null; is_active: boolean }[];
  };
  const programmes: SiteProgramme[] = (must(programmeRows) as unknown as P[]).map((p) => {
    const offered = p.programme_locations.filter((pl) => pl.is_active && locationIds.has(pl.location_id));
    const normal = offered.length ? offered.map((pl) => pl.price_myr ?? p.base_price_myr) : [p.base_price_myr];
    // Same order as the booking page: a coach's own price (1-to-1 only), then the location's, then the programme's.
    const own = p.max_participants === 1 ? coaches.map((c) => c.prices[p.id]) : [];
    const everyCoachHasOwn = own.length > 0 && own.every((x) => x !== undefined);
    return {
      id: p.id, name: p.name, slug: p.slug, description: p.description, category: p.category, audience: p.audience, stage: p.nusa_focus,
      minutes: p.default_duration_minutes, max: p.max_participants, locationIds: offered.map((pl) => pl.location_id),
      normalPrice: showPrices ? (range(normal)?.from ?? null) : null,
      price: showPrices ? range([...(everyCoachHasOwn ? [] : normal), ...own]) : null,
    };
  });

  type K = {
    id: string; name: string; description: string | null; audience: string; price_myr: number; credits: number; validity_days: number; sale_ends_on: string | null; price_per_coach: boolean;
    package_programmes: { programmes: { name: string } | null }[]; package_locations: { locations: { name: string } | null }[];
    package_coaches: { coach_id: string; coaches: { display_name: string; show_on_website: boolean; is_active: boolean } | null }[];
  };
  const packagePrices = must(packagePriceRows) as { package_id: string; coach_id: string; price_myr: number }[];
  const today = todayYmd();
  const packages: SitePackage[] = (must(packageRows) as unknown as K[])
    .filter((k) => !k.sale_ends_on || k.sale_ends_on >= today)
    // A package made for particular coaches is shown only when one of them is.
    .filter((k) => k.package_coaches.length === 0 || k.package_coaches.some((x) => x.coaches?.show_on_website && x.coaches.is_active))
    .map((k) => {
      const only = new Set(k.package_coaches.map((x) => x.coach_id));
      const own = packagePrices.filter((x) => x.package_id === k.id && (only.size === 0 || only.has(x.coach_id))).map((x) => x.price_myr);
      return {
        id: k.id, name: k.name, description: k.description, audience: k.audience, credits: k.credits, validityDays: k.validity_days, perCoach: k.price_per_coach,
        programmes: k.package_programmes.flatMap((x) => (x.programmes ? [x.programmes.name] : [])),
        locations: k.package_locations.flatMap((x) => (x.locations ? [x.locations.name] : [])),
        coaches: k.package_coaches.flatMap((x) => (x.coaches?.show_on_website && x.coaches.is_active ? [x.coaches.display_name] : [])),
        price: showPrices ? range(k.price_per_coach && own.length ? own : [k.price_myr]) : null,
      };
    });

  const main = pickMain(programmes, locations);
  const rank = (p: SiteProgramme) => (p.id === main?.id ? 0 : isBundle(p) ? 2 : 1);
  // Not `must`: the website also works before the academy has written anything.
  const content = new Map((contentRows.data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value]));
  const photo = content.get("home_photo");

  return {
    faq: (Array.isArray(content.get("faq")) ? (content.get("faq") as { q: string; a: string }[]) : []),
    homePhoto: typeof photo === "string" ? `/site-photo/${photo.split("/")[1]}` : null,
    settings: {
      whatsapp: str("website.whatsapp"),
      email: str("website.email"),
      social: (["instagram", "tiktok", "facebook"] as const).flatMap((k) => {
        const url = str(`website.${k}`);
        return url ? [{ label: { instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook" }[k], url }] : [];
      }),
      cancelHours: num("booking.cancel_window_hours", 24),
      rescheduleHours: num("booking.reschedule_window_hours", 24),
      leadHours: num("booking.min_lead_hours", 12),
      advanceDays: num("booking.max_advance_days", 60),
      lateFeePercent: num("booking.late_cancel_fee_percent", 50),
      lateUsesCredit: settings.get("credits.deduct_on_late_cancel") !== false,
      payWithinMinutes: num("booking.pay_within_minutes", 120),
      payMethods: (must(payRows) as { name: string }[]).map((m) => m.name),
    },
    locations, packages, coaches,
    // The lesson most people start with first, lessons that are really bundles last; else the academy's own order.
    programmes: programmes.sort((a, b) => rank(a) - rank(b)),
  };
}

const cachedLoad = unstable_cache(load, ["site-2"], { revalidate: 300, tags: [SITE_TAG] });

/**
 * The website's content, or null when this deployment has no public website (then only the sign-in
 * landing page shows). Throws when the database cannot answer: visitors and Google then get an error
 * page to retry, never "this page does not exist".
 */
export const getSite = cache(async (): Promise<Site | null> => {
  if (!BRAND.publicSite || DEMO_MODE || !isSupabaseConfigured) return null;
  // Never prepared at build time: a build without the database would fix the wrong page in place.
  await connection();
  return cachedLoad();
});

/** The same for pages that must open in any case (home, privacy notice): null when the content cannot be read. */
export const getSiteOrNull = cache(async (): Promise<Site | null> => {
  try {
    return await getSite();
  } catch (e) {
    unstable_rethrow(e);
    console.error("website content could not be read", e);
    return null;
  }
});

// ---------------------------------------------------------------- free times

export type FreeTime = { coachId: string; locationId: string; at: string; instant: boolean; left: number | null };

const cachedTimes = unstable_cache(
  async (programmeId: string, from: string, to: string, coachId: string | null, locationId: string | null): Promise<FreeTime[]> => {
    const db = createAdminClient();
    if (!db) return [];
    const { data, error } = await db.rpc("website_free_times", {
      p_programme_id: programmeId, p_from: from, p_to: to, p_coach_id: coachId, p_location_id: locationId,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as { c: string; l: string; t: string; auto: boolean; left: number | null }[]).map((r) => ({
      coachId: r.c, locationId: r.l, at: new Date(r.t).toISOString(), instant: r.auto, left: r.left,
    }));
  },
  ["site-times"],
  { revalidate: 120, tags: [SITE_TAG] },
);

/**
 * Free times for one lesson type between two dates (at most 14 days), from the same rules as the
 * booking page. At most two minutes old; the booking itself is always checked again. Null = could not be read.
 */
export async function freeTimes(site: Site, q: { programmeId: string; from: string; to: string; coachId?: string; locationId?: string }): Promise<FreeTime[] | null> {
  try {
    // Coaches' own calendars (busy elsewhere), when they were last read a while ago.
    await refreshBusyTimes(q.coachId ? [q.coachId] : site.coaches.map((c) => c.id), { maxAgeMinutes: 15, timeoutMs: 3000 });
    const now = Date.now();
    return (await cachedTimes(q.programmeId, q.from, q.to, q.coachId ?? null, q.locationId ?? null)).filter((t) => Date.parse(t.at) > now);
  } catch (e) {
    console.error("website free times could not be read", e);
    return null;
  }
}

/** The lesson people start with: the first 1-to-1 lesson in the academy's own order that can be booked, else the first bookable one. */
function pickMain(programmes: SiteProgramme[], locations: SiteLocation[]): SiteProgramme | null {
  const open = new Set(locations.filter((l) => l.hours.length > 0).map((l) => l.id));
  const can = programmes.filter((p) => !isBundle(p) && p.locationIds.some((id) => open.has(id)));
  return can.find((p) => p.category === "private") ?? can[0] ?? null;
}
export const mainProgramme = (site: Site) => pickMain(site.programmes, site.locations);

export const weekAhead = () => {
  const from = todayYmd();
  return { from, to: addDays(from, 6) };
};
