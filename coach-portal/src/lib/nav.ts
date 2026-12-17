import { CalendarDays, CalendarPlus, ClipboardList, Dumbbell, LayoutDashboard, type LucideIcon, Package, Receipt, Settings, Users, Bell, User, Video, Wallet } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Only items whose page exists are shown; flipped to true as each phase ships. */
  ready: boolean;
}

export const COACH_NAV: NavItem[] = [
  { href: "/coach/dashboard", label: "Dashboard", icon: LayoutDashboard, ready: true },
  { href: "/coach/calendar", label: "Calendar", icon: CalendarDays, ready: false },
  { href: "/coach/bookings", label: "Bookings", icon: ClipboardList, ready: false },
  { href: "/coach/clients", label: "Clients", icon: Users, ready: false },
  { href: "/coach/lessons", label: "Lessons", icon: Video, ready: false },
  { href: "/coach/drills", label: "Drills", icon: Dumbbell, ready: false },
  { href: "/coach/packages", label: "Packages", icon: Package, ready: false },
  { href: "/coach/payments", label: "Payments", icon: Wallet, ready: false },
  { href: "/coach/notifications", label: "Notifications", icon: Bell, ready: false },
  { href: "/coach/settings", label: "Settings", icon: Settings, ready: false },
];

export const CLIENT_NAV: NavItem[] = [
  { href: "/app/dashboard", label: "Home", icon: LayoutDashboard, ready: true },
  { href: "/app/bookings", label: "Bookings", icon: CalendarPlus, ready: false },
  { href: "/app/lessons", label: "Lessons", icon: Video, ready: false },
  { href: "/app/practice", label: "Practice", icon: Dumbbell, ready: false },
  { href: "/app/packages", label: "Packages", icon: Package, ready: false },
  { href: "/app/payments", label: "Payments", icon: Receipt, ready: false },
  { href: "/app/notifications", label: "Alerts", icon: Bell, ready: false },
  { href: "/app/profile", label: "Profile", icon: User, ready: false },
];

export const readyItems = (items: NavItem[]) => items.filter((i) => i.ready);
