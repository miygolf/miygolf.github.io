import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PORTALS, portalsForRoles, type PortalKey } from "./portals";
import type { Access } from "./types";

/**
 * The signed-in user's roles and permissions, straight from the database
 * (get_my_access RPC). Cached for the duration of one request.
 * Returns null when signed out.
 */
export const getAccess = cache(async (): Promise<Access | null> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return null;
  const { data, error } = await supabase.rpc("get_my_access");
  if (error || !data) return null;
  return data as Access;
});

export async function requireAccess(): Promise<Access> {
  const access = await getAccess();
  if (!access) redirect("/login");
  return access;
}

/** Guards a portal layout: the user must hold that portal's role. */
export async function requirePortal(key: PortalKey): Promise<Access> {
  const access = await requireAccess();
  if (!PORTALS[key].roles.some((r) => access.roles.includes(r))) redirect("/");
  return access;
}

export function can(access: Access, permission: string) {
  return access.permissions.includes(permission);
}

/** Server-action guard: throws (caught by the action) when a permission is missing. */
export async function requirePermission(permission: string): Promise<Access> {
  const access = await requireAccess();
  if (!can(access, permission)) {
    throw new Error("You do not have permission to do this.");
  }
  return access;
}

export function defaultPortalPath(access: Access): string {
  const first = portalsForRoles(access.roles)[0];
  return first ? first.basePath : "/account/pending";
}
