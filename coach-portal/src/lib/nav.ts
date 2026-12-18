
/** Icons are referenced by NAME so this config can cross the server/client boundary (components cannot). */
export type IconName = "dashboard" | "calendar" | "bookings" | "clients" | "lessons" | "drills" | "packages" | "payments" | "notifications" | "settings" | "new-booking" | "profile" | "receipt";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Only items whose page exists are shown; flipped to true as each phase ships. */
  ready: boolean;
  /** Phone bottom bar only: tuck this item behind a "More" button so five or six items fit at 390 px. */
  more?: boolean;
}

export const COACH_NAV: NavItem[] = [
  { href: "/coach/dashboard", label: "Dashboard", icon: "dashboard", ready: true },
  { href: "/coach/calendar", label: "Calendar", icon: "calendar", ready: true },
  { href: "/coach/bookings", label: "Bookings", icon: "bookings", ready: true },
  { href: "/coach/clients", label: "Clients", icon: "clients", ready: true },
  { href: "/coach/lessons", label: "Lessons", icon: "lessons", ready: true },
  { href: "/coach/drills", label: "Drills", icon: "drills", ready: true },
  { href: "/coach/packages", label: "Packages", icon: "packages", ready: true },
  { href: "/coach/payments", label: "Payments", icon: "payments", ready: true },
  { href: "/coach/notifications", label: "Notifications", icon: "notifications", ready: true },
  { href: "/coach/settings", label: "Settings", icon: "settings", ready: true },
];

export const CLIENT_NAV: NavItem[] = [
  { href: "/app/dashboard", label: "Home", icon: "dashboard", ready: true },
  { href: "/app/bookings", label: "Bookings", icon: "bookings", ready: true },
  { href: "/app/lessons", label: "Lessons", icon: "lessons", ready: true },
  { href: "/app/practice", label: "Practice", icon: "drills", ready: true },
  { href: "/app/packages", label: "Packages", icon: "packages", ready: true, more: true },
  { href: "/app/payments", label: "Payments", icon: "payments", ready: true, more: true },
  { href: "/app/notifications", label: "Alerts", icon: "notifications", ready: true },
  { href: "/app/profile", label: "Profile", icon: "profile", ready: true, more: true },
];

export const readyItems = (items: NavItem[]) => items.filter((i) => i.ready);
