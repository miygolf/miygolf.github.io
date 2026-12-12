import {
  Building2, CalendarDays, ClipboardList, Home, LayoutDashboard, MapPin, Settings, ShieldCheck,
  UserCircle2, Users, UsersRound, Dumbbell, Layers, CalendarPlus, Clock, Inbox, type LucideIcon,
} from "lucide-react";
import type { NavIcon } from "@/lib/auth/portals";

export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  overview: LayoutDashboard,
  users: Users,
  shield: ShieldCheck,
  audit: ClipboardList,
  calendar: CalendarDays,
  students: UsersRound,
  account: UserCircle2,
  family: Home,
  settings: Settings,
  coaches: Dumbbell,
  locations: MapPin,
  programmes: Layers,
  book: CalendarPlus,
  availability: Clock,
  requests: Inbox,
};
export const AcademyIcon = Building2;
