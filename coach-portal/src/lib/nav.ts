
/** Icons are referenced by NAME so this config can cross the server/client boundary (components cannot). */
export type IconName = "dashboard" | "calendar" | "bookings" | "clients" | "lessons" | "drills" | "packages" | "payments" | "notifications" | "settings" | "new-booking" | "profile" | "receipt";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Only items whose page exists are shown; flipped to true as each phase ships. */
  ready: boolean;
}

export const COACH_NAV: NavItem[] = [
  { href: "/coach/dashboard", label: "Dashboard", icon: "dashboard", ready: true },
  { href: "/coach/calendar", label: "Calendar", icon: "calendar", ready: false },
  { href: "/coach/bookings", label: "Bookings", icon: "bookings", ready: false },
  { href: "/coach/clients", label: "Clients", icon: "clients", ready: true },
  { href: "/coach/lessons", label: "Lessons", icon: "lessons", ready: false },
  { href: "/coach/drills", label: "Drills", icon: "drills", ready: false },
  { href: "/coach/packages", label: "Packages", icon: "packages", ready: false },
  { href: "/coach/payments", label: "Payments", icon: "payments", ready: false },
  { href: "/coach/notifications", label: "Notifications", icon: "notifications", ready: false },
  { href: "/coach/settings", label: "Settings", icon: "settings", ready: false },
];

export const CLIENT_NAV: NavItem[] = [
  { href: "/app/dashboard", label: "Home", icon: "dashboard", ready: true },
  { href: "/app/bookings", label: "Bookings", icon: "bookings", ready: false },
  { href: "/app/lessons", label: "Lessons", icon: "lessons", ready: false },
  { href: "/app/practice", label: "Practice", icon: "drills", ready: false },
  { href: "/app/packages", label: "Packages", icon: "packages", ready: false },
  { href: "/app/payments", label: "Payments", icon: "payments", ready: false },
  { href: "/app/notifications", label: "Alerts", icon: "notifications", ready: false },
  { href: "/app/profile", label: "Profile", icon: "profile", ready: true },
];

export const readyItems = (items: NavItem[]) => items.filter((i) => i.ready);
