import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { RoleKey } from "@/lib/auth/types";

export interface UserRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  status: "active" | "invited" | "suspended" | "archived";
  created_at: string;
  roles: RoleKey[];
}

export async function listUsers({ q, role }: { q?: string; role?: string }) {
  const supabase = await createClient();
  let query = supabase
    .from("profiles")
    .select("id, full_name, email, phone, status, created_at, user_roles!user_roles_user_id_fkey(roles(key))")
    .order("created_at", { ascending: false })
    .limit(500);
  if (q) {
    const term = q.replace(/[%_,()]/g, " ").trim();
    if (term) query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%`);
  }
  const { data, error } = await query;
  if (error) return { users: [] as UserRow[], error: error.message };

  type Raw = Omit<UserRow, "roles"> & { user_roles: { roles: { key: RoleKey } | null }[] };
  let users: UserRow[] = ((data ?? []) as unknown as Raw[]).map(({ user_roles, ...u }) => ({
    ...u,
    roles: user_roles.map((r) => r.roles?.key).filter(Boolean) as RoleKey[],
  }));
  if (role === "none") users = users.filter((u) => u.roles.length === 0);
  else if (role) users = users.filter((u) => u.roles.includes(role as RoleKey));
  return { users, error: null };
}
