import { BarChart3, Crosshair, Home, LayoutGrid, MapPin, Briefcase, Gauge, Map, Users, UserCircle2, ClipboardList, Medal, type LucideIcon } from 'lucide-react'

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
  { to: '/handicap', label: 'Handicap', icon: Gauge },
  { to: '/courses', label: 'My Courses', icon: Map },
  { to: '/coaching', label: 'Coaching', icon: Users },
  { to: '/pro', label: 'NGShot Pro', icon: Medal },
  { to: '/profile', label: 'Profile & Settings', icon: UserCircle2 },
]

export const mobileNav: NavItem[] = [...primaryNav, { to: '/more', label: 'More', icon: LayoutGrid }]

const more = (to: string) => moreNav.find(n => n.to === to)!
export const desktopNav: NavItem[] = [
  primaryNav[0],
  primaryNav[1],
  primaryNav[2],
  more('/shots'),
  more('/bag'),
  { ...primaryNav[3], label: 'Performance' },
  more('/handicap'),
  more('/courses'),
  more('/coaching'),
  more('/pro'),
  more('/profile'),
]
