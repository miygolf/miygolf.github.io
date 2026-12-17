import { BarChart3, Crosshair, Home, LayoutGrid, MapPin, Briefcase, Users, UserCircle2, ClipboardList, Compass, type LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

export const primaryNav: NavItem[] = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/gps', label: 'GPS', icon: MapPin },
  { to: '/scorecard', label: 'Scorecard', icon: ClipboardList },
  { to: '/performance', label: 'Stats', icon: BarChart3 },
]

export const moreNav: NavItem[] = [
  { to: '/shots', label: 'Shot Tracker', icon: Crosshair },
  { to: '/bag', label: 'My Bag', icon: Briefcase },
  { to: '/coaching', label: 'Coaching', icon: Users },
  { to: '/guide', label: 'Course guide', icon: Compass },
  { to: '/profile', label: 'Profile & Settings', icon: UserCircle2 },
]

export const mobileNav: NavItem[] = [...primaryNav, { to: '/more', label: 'More', icon: LayoutGrid }]

export const desktopNav: NavItem[] = [
  primaryNav[0],
  primaryNav[1],
  primaryNav[2],
  moreNav[0],
  moreNav[1],
  { ...primaryNav[3], label: 'Performance' },
  moreNav[2],
  moreNav[3],
  moreNav[4],
]
