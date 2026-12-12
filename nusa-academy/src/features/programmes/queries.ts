import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface ProgrammeRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  audience: string;
  nusa_focus: string | null;
  default_duration_minutes: number;
  max_participants: number;
  base_price_myr: number | null;
  auto_booking_enabled: boolean;
  is_active: boolean;
  sort_order: number;
}

export async function listProgrammes() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("programmes")
    .select("*, programme_locations(location_id, price_myr, is_active)")
    .order("is_active", { ascending: false })
    .order("sort_order")
    .order("name");
  return {
    rows: (data ?? []) as (ProgrammeRow & { programme_locations: { location_id: string; price_myr: number | null; is_active: boolean }[] })[],
    error: error?.message ?? null,
  };
}

export async function getProgramme(id: string) {
  const supabase = await createClient();
  const [p, links, locations] = await Promise.all([
    supabase.from("programmes").select("*").eq("id", id).maybeSingle(),
    supabase.from("programme_locations").select("location_id, price_myr, is_active").eq("programme_id", id),
    supabase.from("locations").select("id, name, city, is_active").order("name"),
  ]);
  if (p.error) throw new Error(`Could not load the programme: ${p.error.message}`);
  if (!p.data) return null;
  return {
    programme: p.data as ProgrammeRow,
    links: (links.data ?? []) as { location_id: string; price_myr: number | null; is_active: boolean }[],
    locations: (locations.data ?? []) as { id: string; name: string; city: string; is_active: boolean }[],
  };
}
