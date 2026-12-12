import type { RoleKey } from "./types";

export type PortalKey = "admin" | "manager" | "coach" | "student" | "parent";

export type NavIcon =
  | "overview" | "users" | "shield" | "audit" | "calendar" | "students"
  | "account" | "family" | "settings" | "coaches" | "locations" | "programmes"
  | "book" | "availability" | "requests";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  /** Hidden unless the user holds this permission (Super Admin holds all). */
  permission?: string;
  /** Shown in the phone bottom bar (max 4; the rest sit under "More"). */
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
      { href: "/admin/schedule", label: "Schedule", icon: "calendar", mobile: true },
      { href: "/admin/students", label: "Students", icon: "students", mobile: true },
      { href: "/admin/coaches", label: "Coaches", icon: "coaches", mobile: true },
      { href: "/admin/locations", label: "Locations", icon: "locations" },
      { href: "/admin/programmes", label: "Programmes", icon: "programmes" },
      { href: "/admin/users", label: "Users & roles", icon: "users" },
      { href: "/admin/access", label: "Permissions", icon: "shield" },
      { href: "/admin/settings", label: "Settings", icon: "settings" },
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
      { href: "/manager/schedule", label: "Schedule", icon: "calendar", permission: "bookings.view_all", mobile: true },
      { href: "/manager/students", label: "Students", icon: "students", permission: "students.view", mobile: true },
      { href: "/manager/coaches", label: "Coaches", icon: "coaches", permission: "coaches.view", mobile: true },
      { href: "/manager/locations", label: "Locations", icon: "locations", permission: "locations.manage", mobile: true },
      { href: "/manager/programmes", label: "Programmes", icon: "programmes", permission: "programmes.manage" },
      { href: "/manager/users", label: "Users", icon: "users", permission: "users.view" },
      { href: "/manager/settings", label: "Settings", icon: "settings", permission: "settings.manage" },
      { href: "/manager/audit", label: "Audit log", icon: "audit", permission: "audit.view" },
    ],
  },
  coach: {
    key: "coach",
    label: "Coach",
    role: "coach",
    basePath: "/coach",
    tagline: "Your coaching day",
    nav: [
      { href: "/coach", label: "Today", icon: "overview", mobile: true },
      { href: "/coach/bookings", label: "Bookings", icon: "requests", mobile: true },
      { href: "/coach/availability", label: "Availability", icon: "availability", mobile: true },
    ],
  },
  student: {
    key: "student",
    label: "Student",
    role: "student",
    basePath: "/student",
    tagline: "Your NUSA Journey",
    nav: [
      { href: "/student", label: "My journey", icon: "overview", mobile: true },
      { href: "/student/book", label: "Book", icon: "book", mobile: true },
      { href: "/student/bookings", label: "My bookings", icon: "calendar", mobile: true },
    ],
  },
  parent: {
    key: "parent",
    label: "Parent / Guardian",
    role: "parent",
    basePath: "/parent",
    tagline: "Your family's golf",
    nav: [
      { href: "/parent", label: "My family", icon: "family", mobile: true },
      { href: "/parent/book", label: "Book", icon: "book", mobile: true },
      { href: "/parent/bookings", label: "Bookings", icon: "calendar", mobile: true },
      { href: "/parent/register-junior", label: "Add a junior", icon: "students", mobile: true },
    ],
  },
};

/** Order decides the default portal for people with several roles. */
export const PORTAL_PRIORITY: PortalKey[] = ["admin", "manager", "coach", "parent", "student"];

export function portalsForRoles(roles: RoleKey[]): Portal[] {
  return PORTAL_PRIORITY.filter((k) => roles.includes(PORTALS[k].role)).map((k) => PORTALS[k]);
}
