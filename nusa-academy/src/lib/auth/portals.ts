import type { RoleKey } from "./types";
import { BRAND } from "@/lib/brand";

export type PortalKey = "admin" | "manager" | "coach" | "student" | "parent";

export type NavIcon =
  | "overview" | "users" | "shield" | "audit" | "calendar" | "students"
  | "account" | "family" | "settings" | "coaches" | "locations" | "programmes"
  | "book" | "availability" | "requests" | "packages" | "payments" | "attendance" | "earnings"
  | "drills" | "progress" | "practice" | "messages" | "reports" | "golfer" | "terms" | "video" | "website";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  /** Hidden unless the user holds this permission (Super Admin holds all). */
  permission?: string;
  /** Shown in the phone bottom bar (max 4; the rest sit under "More"). */
  mobile?: boolean;
  /** A link to another site (opens in a new tab), e.g. the academy's video app. */
  external?: boolean;
}

export interface Portal {
  key: PortalKey;
  label: string;
  /** Roles that open this portal. */
  roles: RoleKey[];
  basePath: `/${PortalKey}`;
  tagline: string;
  nav: NavItem[];
}

/** The public website's page, for the academies that have one. */
const WEBSITE = (base: string): NavItem[] =>
  BRAND.publicSite ? [{ href: `${base}/website`, label: "Website", icon: "website", permission: "settings.manage" }] : [];

/**
 * Navigation only lists modules that are BUILT. New items are added as each
 * roadmap phase ships, so there are never buttons that do nothing.
 */
export const PORTALS: Record<PortalKey, Portal> = {
  admin: {
    key: "admin",
    label: "Super Admin",
    roles: ["super_admin", "owner"],
    basePath: "/admin",
    tagline: "Academy command centre",
    nav: [
      { href: "/admin", label: "Overview", icon: "overview", mobile: true },
      { href: "/admin/schedule", label: "Schedule", icon: "calendar", mobile: true },
      { href: "/admin/students", label: "Students", icon: "students", mobile: true },
      { href: "/admin/payments", label: "Payments", icon: "payments", mobile: true },
      { href: "/admin/attendance", label: "Attendance", icon: "attendance" },
      { href: "/admin/packages", label: "Packages", icon: "packages" },
      { href: "/admin/coach-pay", label: "Coach pay", icon: "earnings" },
      { href: "/admin/coaches", label: "Coaches", icon: "coaches" },
      { href: "/admin/drills", label: "Drill library", icon: "drills" },
      { href: "/admin/reports", label: "Reports", icon: "reports" },
      { href: "/admin/messages", label: "Messages", icon: "messages" },
      { href: "/admin/locations", label: "Locations", icon: "locations" },
      { href: "/admin/programmes", label: "Programmes", icon: "programmes" },
      { href: "/admin/users", label: "Users & roles", icon: "users" },
      { href: "/admin/access", label: "Permissions", icon: "shield" },
      ...WEBSITE("/admin"),
      { href: "/admin/settings", label: "Settings", icon: "settings" },
      { href: "/admin/terms", label: "Terms & Conditions", icon: "terms" },
      { href: "/admin/audit", label: "Audit log", icon: "audit" },
    ],
  },
  manager: {
    key: "manager",
    label: "Manager",
    roles: ["manager"],
    basePath: "/manager",
    tagline: "Academy operations",
    nav: [
      { href: "/manager", label: "Overview", icon: "overview", mobile: true },
      { href: "/manager/schedule", label: "Schedule", icon: "calendar", permission: "bookings.view_all", mobile: true },
      { href: "/manager/students", label: "Students", icon: "students", permission: "students.view", mobile: true },
      { href: "/manager/payments", label: "Payments", icon: "payments", permission: "payments.view", mobile: true },
      { href: "/manager/attendance", label: "Attendance", icon: "attendance", permission: "attendance.manage" },
      { href: "/manager/packages", label: "Packages", icon: "packages", permission: "packages.manage" },
      { href: "/manager/coach-pay", label: "Coach pay", icon: "earnings", permission: "finance.view" },
      { href: "/manager/coaches", label: "Coaches", icon: "coaches", permission: "coaches.view" },
      { href: "/manager/drills", label: "Drill library", icon: "drills", permission: "drills.manage" },
      { href: "/manager/reports", label: "Reports", icon: "reports", permission: "reports.generate" },
      { href: "/manager/messages", label: "Messages", icon: "messages", permission: "notifications.send" },
      { href: "/manager/locations", label: "Locations", icon: "locations", permission: "locations.manage" },
      { href: "/manager/programmes", label: "Programmes", icon: "programmes", permission: "programmes.manage" },
      { href: "/manager/users", label: "Users", icon: "users", permission: "users.view" },
      ...WEBSITE("/manager"),
      { href: "/manager/settings", label: "Settings", icon: "settings", permission: "settings.manage" },
      { href: "/manager/terms", label: "Terms & Conditions", icon: "terms", permission: "settings.manage" },
      { href: "/manager/audit", label: "Audit log", icon: "audit", permission: "audit.view" },
    ],
  },
  coach: {
    key: "coach",
    label: "Coach",
    roles: ["coach"],
    basePath: "/coach",
    tagline: "Your coaching day",
    nav: [
      { href: "/coach", label: "Today", icon: "overview", mobile: true },
      { href: "/coach/bookings", label: "Bookings", icon: "requests", mobile: true },
      { href: "/coach/students", label: "Students", icon: "students", mobile: true },
      { href: "/coach/attendance", label: "Attendance", icon: "attendance", mobile: true },
      { href: "/coach/drills", label: "Drill library", icon: "drills" },
      { href: "/coach/earnings", label: "Earnings", icon: "earnings" },
      { href: "/coach/availability", label: "Availability", icon: "availability" },
    ],
  },
  student: {
    key: "student",
    label: "Student",
    roles: ["student"],
    basePath: "/student",
    tagline: `Your ${BRAND.journey}`,
    nav: [
      { href: "/student", label: "My journey", icon: "overview", mobile: true },
      { href: "/student/book", label: "Book", icon: "book", mobile: true },
      { href: "/student/bookings", label: "My bookings", icon: "calendar", mobile: true },
      { href: "/student/practice", label: "Practice", icon: "practice", mobile: true },
      { href: "/student/progress", label: "Progress & videos", icon: "progress" },
      { href: "/student/packages", label: "Packages", icon: "packages" },
      { href: "/student/profile", label: "Golf profile", icon: "golfer" },
    ],
  },
  parent: {
    key: "parent",
    label: "Parent / Guardian",
    roles: ["parent"],
    basePath: "/parent",
    tagline: "Your family's golf",
    nav: [
      { href: "/parent", label: "My family", icon: "family", mobile: true },
      { href: "/parent/book", label: "Book", icon: "book", mobile: true },
      { href: "/parent/bookings", label: "Bookings", icon: "calendar", mobile: true },
      { href: "/parent/progress", label: "Progress", icon: "progress", mobile: true },
      { href: "/parent/practice", label: "Practice", icon: "practice" },
      { href: "/parent/packages", label: "Packages", icon: "packages" },
      { href: "/parent/profile", label: "Golf profiles", icon: "golfer" },
      { href: "/parent/register-junior", label: "Add a junior", icon: "students" },
    ],
  },
};

/** Order decides the default portal for people with several roles. */
export const PORTAL_PRIORITY: PortalKey[] = ["admin", "manager", "coach", "parent", "student"];

export function portalsForRoles(roles: RoleKey[]): Portal[] {
  return PORTAL_PRIORITY.filter((k) => PORTALS[k].roles.some((r) => roles.includes(r))).map((k) => PORTALS[k]);
}

/** The portal's name for this person: an Owner sees "Owner" (or "Super Admin & Owner"); only they see it. */
export function portalLabel(portal: Portal, roles: RoleKey[]): string {
  if (portal.key !== "admin" || !roles.includes("owner")) return portal.label;
  return roles.includes("super_admin") ? "Super Admin & Owner" : "Owner";
}
