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
 * only a Super Admin grants or removes Super Admin and Owner, or changes a Super
 * Admin's account; a Super Admin or an Owner grants or removes Manager.
 */
export function canGrantRole(viewer: readonly RoleKey[], role: RoleKey): boolean {
  if (viewer.includes("super_admin")) return true;
  if (role === "super_admin" || role === "owner") return false;
  if (role === "manager") return viewer.includes("owner");
  return true;
}

/** May the viewer change this person's roles at all? */
export function canChangeUser(viewer: readonly RoleKey[], target: readonly RoleKey[]): boolean {
  return viewer.includes("super_admin") || !target.includes("super_admin");
}

/** May the viewer suspend or reactivate this person? */
export function canSetStatus(viewer: readonly RoleKey[], target: readonly RoleKey[]): boolean {
  if (viewer.includes("super_admin")) return true;
  if (target.includes("super_admin") || target.includes("owner")) return false;
  return !target.includes("manager") || viewer.includes("owner");
}
