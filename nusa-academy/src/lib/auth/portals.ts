import type { RoleKey } from "./types";

export type PortalKey = "admin" | "manager" | "coach" | "student" | "parent";

export type NavIcon =
  | "overview" | "users" | "shield" | "audit" | "calendar" | "students"
  | "account" | "family" | "settings" | "coaches" | "locations";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  /** Hidden unless the user holds this permission (Super Admin holds all). */
  permission?: string;
  /** Shown in the phone bottom bar (max 4 + Account). */
  mobile?: boolean;
}

export interface Portal {
  key: PortalKey;
  label: string;
  role: RoleKey;
  basePath: `/${PortalKey}`;
  tagline: string;
  nav: NavItem[];
}

/**
 * Navigation only lists modules that are BUILT. New items are added as each
 * roadmap phase ships, so there are never buttons that do nothing.
 */
export const PORTALS: Record<PortalKey, Portal> = {
  admin: {
    key: "admin",
    label: "Super Admin",
    role: "super_admin",
    basePath: "/admin",
    tagline: "Academy command centre",
    nav: [
      { href: "/admin", label: "Overview", icon: "overview", mobile: true },
      { href: "/admin/users", label: "Users & roles", icon: "users", mobile: true },
      { href: "/admin/access", label: "Permissions", icon: "shield", mobile: true },
      { href: "/admin/audit", label: "Audit log", icon: "audit" },
    ],
  },
  manager: {
    key: "manager",
    label: "Manager",
    role: "manager",
    basePath: "/manager",
    tagline: "Academy operations",
    nav: [
      { href: "/manager", label: "Overview", icon: "overview", mobile: true },
      { href: "/manager/users", label: "Users", icon: "users", permission: "users.view", mobile: true },
      { href: "/manager/audit", label: "Audit log", icon: "audit", permission: "audit.view" },
    ],
  },
  coach: {
    key: "coach",
    label: "Coach",
    role: "coach",
    basePath: "/coach",
    tagline: "Your coaching day",
    nav: [{ href: "/coach", label: "Today", icon: "calendar", mobile: true }],
  },
  student: {
    key: "student",
    label: "Student",
    role: "student",
    basePath: "/student",
    tagline: "Your NUSA Journey",
    nav: [{ href: "/student", label: "My journey", icon: "overview", mobile: true }],
  },
  parent: {
    key: "parent",
    label: "Parent / Guardian",
    role: "parent",
    basePath: "/parent",
    tagline: "Your family's golf",
    nav: [
      { href: "/parent", label: "My family", icon: "family", mobile: true },
      { href: "/parent/register-junior", label: "Add a junior", icon: "students", mobile: true },
    ],
  },
};

/** Order decides the default portal for people with several roles. */
export const PORTAL_PRIORITY: PortalKey[] = ["admin", "manager", "coach", "parent", "student"];

export function portalsForRoles(roles: RoleKey[]): Portal[] {
  return PORTAL_PRIORITY.filter((k) => roles.includes(PORTALS[k].role)).map((k) => PORTALS[k]);
}
