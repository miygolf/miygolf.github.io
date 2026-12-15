import type { RoleKey } from "@/lib/auth/types";

export const ROLE_OPTIONS = [
  { key: "coach", label: "Coach" },
  { key: "manager", label: "Manager" },
  { key: "student", label: "Student" },
  { key: "parent", label: "Parent / Guardian" },
  { key: "owner", label: "Owner" },
  { key: "super_admin", label: "Super Admin" },
] as const;

/**
 * What a person may change on others (the database checks the same rules):
 * only a Super Admin grants Super Admin or changes a Super Admin's account; a
 * Super Admin or an Owner grants or removes Manager. The Owner role is set only
 * in the database, and only an Owner sees who the Owner is. Nobody changes an
 * Owner in the app (an Owner may only change their own everyday roles).
 */
export function canGrantRole(viewer: readonly RoleKey[], role: RoleKey): boolean {
  if (role === "owner") return false;
  if (viewer.includes("super_admin")) return true;
  if (role === "super_admin") return false;
  if (role === "manager") return viewer.includes("owner");
  return true;
}

/** May the viewer change this person's roles at all? */
export function canChangeUser(viewer: readonly RoleKey[], target: readonly RoleKey[], self = false): boolean {
  if (target.includes("super_admin") && !viewer.includes("super_admin")) return false;
  if (target.includes("owner") && !self) return false;
  return true;
}

/** May the viewer grant or remove this role on this person? */
export function canChangeRole(viewer: readonly RoleKey[], target: readonly RoleKey[], role: RoleKey, self = false): boolean {
  if (target.includes("owner") && role === "super_admin") return false;
  return canChangeUser(viewer, target, self) && canGrantRole(viewer, role);
}

/** The role filter: the Owner role only for an Owner. */
export function visibleRoleOptions(viewer: readonly RoleKey[]) {
  return ROLE_OPTIONS.filter((r) => r.key !== "owner" || viewer.includes("owner"));
}

/** May the viewer suspend or reactivate this person? */
export function canSetStatus(viewer: readonly RoleKey[], target: readonly RoleKey[]): boolean {
  if (target.includes("owner")) return false;
  if (viewer.includes("super_admin")) return true;
  if (target.includes("super_admin")) return false;
  return !target.includes("manager") || viewer.includes("owner");
}
