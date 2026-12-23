import {
  Building2, CalendarDays, ClipboardList, Home, LayoutDashboard, MapPin, Settings, ShieldCheck,
  UserCircle2, Users, UsersRound, Dumbbell, Layers, CalendarPlus, Clock, Inbox, Package, Wallet, ClipboardCheck, Banknote, ListChecks, TrendingUp, Target, Megaphone, BarChart3, IdCard, FileText, Globe, Video, type LucideIcon,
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
  packages: Package,
  payments: Wallet,
  attendance: ClipboardCheck,
  earnings: Banknote,
  drills: ListChecks,
  progress: TrendingUp,
  practice: Target,
  messages: Megaphone,
  reports: BarChart3,
  golfer: IdCard,
  terms: FileText,
  video: Video,
  website: Globe,
};
export const AcademyIcon = Building2;
