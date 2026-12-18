import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface CoachRow {
  id: string;
  profile_id: string;
  display_name: string;
  title: string | null;
  bio: string | null;
  specialties: string[];
  certifications: string | null;
  default_lesson_minutes: number;
  auto_booking_enabled: boolean;
  is_active: boolean;
  video_app_name: string | null;
  video_app_url: string | null;
  created_at: string;
}

type LocLink = { location_id: string; is_primary: boolean; locations: { name: string; is_active: boolean } | null };

export async function listCoaches() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("coaches")
    .select("*, profiles(email, phone, status), coach_locations(location_id, is_primary, locations(name, is_active)), student_coaches(count)")
    .order("is_active", { ascending: false })
    .order("display_name");
  return {
    rows: (data ?? []) as unknown as (CoachRow & {
      profiles: { email: string | null; phone: string | null; status: string } | null;
      coach_locations: LocLink[];
      student_coaches: { count: number }[];
    })[],
    error: error?.message ?? null,
  };
}

export async function getCoach(id: string) {
  const supabase = await createClient();
  const [c, links, locations, students, programmes, prices] = await Promise.all([
    supabase.from("coaches").select("*, profiles(email, phone, status)").eq("id", id).maybeSingle(),
    supabase.from("coach_locations").select("location_id, is_primary, locations(name, city, is_active)").eq("coach_id", id),
    supabase.from("locations").select("id, name, is_active").order("name"),
    supabase
      .from("student_coaches")
      .select("is_primary, students(id, first_name, last_name, is_junior, status)")
      .eq("coach_id", id),
    supabase.from("programmes").select("id, name, base_price_myr, is_active").eq("is_active", true).eq("max_participants", 1).order("sort_order").order("name"),
    supabase.from("coach_prices").select("programme_id, price_myr").eq("coach_id", id),
  ]);
  if (c.error) throw new Error(`Could not load the coach: ${c.error.message}`);
  if (!c.data) return null;
  return {
    coach: c.data as unknown as CoachRow & { profiles: { email: string | null; phone: string | null; status: string } | null },
    links: (links.data ?? []) as unknown as { location_id: string; is_primary: boolean; locations: { name: string; city: string; is_active: boolean } | null }[],
    locations: (locations.data ?? []) as { id: string; name: string; is_active: boolean }[],
    programmes: (programmes.data ?? []) as { id: string; name: string; base_price_myr: number | null }[],
    prices: Object.fromEntries(((prices.data ?? []) as { programme_id: string; price_myr: number }[]).map((p) => [p.programme_id, p.price_myr])) as Record<string, number>,
    students: ((students.data ?? []) as unknown as {
      is_primary: boolean;
      students: { id: string; first_name: string; last_name: string; is_junior: boolean; status: string } | null;
    }[]).filter((s) => s.students),
  };
}

/** Active coaches for pickers. */
export async function listCoachOptions() {
  const supabase = await createClient();
  const { data } = await supabase.from("coaches").select("id, display_name").eq("is_active", true).order("display_name");
  return (data ?? []) as { id: string; display_name: string }[];
}
