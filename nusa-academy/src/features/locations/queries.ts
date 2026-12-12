import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface LocationRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  address_line1: string;
  address_line2: string | null;
  postcode: string | null;
  city: string;
  state: string;
  phone: string | null;
  email: string | null;
  whatsapp: string | null;
  latitude: number | null;
  longitude: number | null;
  max_concurrent_sessions: number | null;
  auto_booking_enabled: boolean;
  is_active: boolean;
}

export interface LocationSummary {
  location_id: string;
  name: string;
  city: string;
  is_active: boolean;
  auto_booking_enabled: boolean;
  coaches: number;
  students: number;
  facilities: number;
  programmes: number;
  open_days: number;
}

export async function listLocationSummaries() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("location_summary");
  return { rows: (data ?? []) as LocationSummary[], error: error?.message ?? null };
}

/** Active locations for pickers (every signed-in user may read these). */
export async function listLocationOptions() {
  const supabase = await createClient();
  const { data } = await supabase.from("locations").select("id, name, is_active").order("name");
  return (data ?? []) as { id: string; name: string; is_active: boolean }[];
}

export async function getLocation(id: string) {
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);
  const [loc, hours, closures, facilities, programmes, coaches] = await Promise.all([
    supabase.from("locations").select("*").eq("id", id).maybeSingle(),
    supabase.from("location_operating_hours").select("weekday, opens_at, closes_at").eq("location_id", id).order("weekday").order("opens_at"),
    supabase.from("location_closures").select("id, starts_on, ends_on, reason").eq("location_id", id).gte("ends_on", today).order("starts_on"),
    supabase.from("location_facilities").select("id, name, facility_type, capacity, is_bookable, is_active, notes").eq("location_id", id).order("name"),
    supabase
      .from("programme_locations")
      .select("price_myr, is_active, programmes(id, name, base_price_myr, is_active)")
      .eq("location_id", id),
    supabase.from("coach_locations").select("is_primary, coaches(id, display_name, title, is_active)").eq("location_id", id),
  ]);
  if (loc.error) throw new Error(`Could not load the location: ${loc.error.message}`);
  if (!loc.data) return null;
  return {
    location: loc.data as LocationRow,
    hours: (hours.data ?? []) as { weekday: number; opens_at: string; closes_at: string }[],
    closures: (closures.data ?? []) as { id: string; starts_on: string; ends_on: string; reason: string | null }[],
    facilities: (facilities.data ?? []) as {
      id: string; name: string; facility_type: string; capacity: number; is_bookable: boolean; is_active: boolean; notes: string | null;
    }[],
    programmes: ((programmes.data ?? []) as unknown as {
      price_myr: number | null; is_active: boolean;
      programmes: { id: string; name: string; base_price_myr: number | null; is_active: boolean } | null;
    }[]).filter((p) => p.programmes),
    coaches: ((coaches.data ?? []) as unknown as {
      is_primary: boolean; coaches: { id: string; display_name: string; title: string | null; is_active: boolean } | null;
    }[]).filter((c) => c.coaches),
  };
}
