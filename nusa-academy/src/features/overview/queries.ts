import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface Overview {
  students_total: number;
  students_active: number;
  students_junior: number;
  students_new_30d: number;
  parents_total: number;
  coaches_active: number;
  locations_active: number;
  facilities_active: number;
  programmes_active: number;
  users_total: number;
  users_invited: number;
}

export async function getOverview(): Promise<{ data: Overview | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_overview");
  return { data: (data as Overview) ?? null, error: error?.message ?? null };
}

export async function getSetupChecklist(base: "/admin" | "/manager" = "/admin") {
  const supabase = await createClient();
  const count = async (table: string) => {
    const { count } = await supabase.from(table).select("*", { count: "exact", head: true });
    return count ?? 0;
  };
  const [locations, hours, coaches, coachLocations, programmes, offered, students, packages, managers] = await Promise.all([
    count("locations"),
    count("location_operating_hours"),
    count("coaches"),
    count("coach_locations"),
    count("programmes"),
    count("programme_locations"),
    count("students"),
    count("packages"),
    supabase
      .from("user_roles")
      .select("user_id, roles!inner(key)", { count: "exact", head: true })
      .eq("roles.key", "manager")
      .then((r) => r.count ?? 0),
  ]);
  return [
    { label: "Invite your managers", done: managers > 0, href: `${base}/users`, optional: true },
    { label: "Add coaching locations", done: locations > 0, href: `${base}/locations` },
    { label: "Set opening hours", done: hours > 0, href: `${base}/locations` },
    { label: "Invite your coaches", done: coaches > 0, href: `${base}/users` },
    { label: "Assign coaches to locations", done: coachLocations > 0, href: `${base}/coaches` },
    { label: "Create programmes", done: programmes > 0, href: `${base}/programmes` },
    { label: "Choose where each programme runs", done: offered > 0, href: `${base}/programmes` },
    { label: "Add or invite students", done: students > 0, href: `${base}/students` },
    { label: "Create lesson packages", done: packages > 0, phase: 4 },
  ] as { label: string; done: boolean; href?: string; optional?: boolean; phase?: number }[];
}
