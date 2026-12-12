import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface Overview {
  students_total: number;
  students_active: number;
  students_new_30d: number;
  coaches_active: number;
  locations_active: number;
  programmes_active: number;
  users_total: number;
  users_invited: number;
}

export async function getOverview(): Promise<{ data: Overview | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_overview");
  return { data: (data as Overview) ?? null, error: error?.message ?? null };
}

export async function getSetupChecklist() {
  const supabase = await createClient();
  const count = async (table: string) => {
    const { count } = await supabase.from(table).select("*", { count: "exact", head: true });
    return count ?? 0;
  };
  const [locations, coaches, programmes, packages, managers] = await Promise.all([
    count("locations"),
    count("coaches"),
    count("programmes"),
    count("packages"),
    supabase
      .from("user_roles")
      .select("user_id, roles!inner(key)", { count: "exact", head: true })
      .eq("roles.key", "manager")
      .then((r) => r.count ?? 0),
  ]);
  return [
    { label: "Invite your managers", done: managers > 0, href: "/admin/users" },
    { label: "Review manager permissions", done: false, href: "/admin/access", optional: true },
    { label: "Invite your coaches", done: coaches > 0, href: "/admin/users" },
    { label: "Add coaching locations", done: locations > 0, phase: 2 },
    { label: "Create programmes", done: programmes > 0, phase: 2 },
    { label: "Create lesson packages", done: packages > 0, phase: 4 },
  ];
}
