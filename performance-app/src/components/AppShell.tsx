import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom'
import { CloudOff, RefreshCw } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { desktopNav, mobileNav, moreNav } from './nav'
import { cx, NewBadge } from './ui'
import { useOnline } from '../hooks/useOnline'
import { usePendingCount, useProfile } from '../hooks/useData'
import { useAuth } from '../lib/auth'
import { cloudConfigured } from '../lib/supabase'
import UpdateToast from './UpdateToast'
import { useNotices } from '../lib/notices'
import { useNoticeRunner } from '../hooks/useNoticeRunner'
import { useProRunner } from '../hooks/useProRunner'

const logo = import.meta.env.BASE_URL + 'icons/logo.png'

function StatusChip() {
  const online = useOnline()
  const pending = usePendingCount()
  const { session, ended, needsCode } = useAuth()
  if (!online)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-warn/15 px-2.5 py-1 text-xs font-semibold text-warn" role="status">
        <CloudOff className="size-3.5" aria-hidden /> Offline
      </span>
    )
  if (ended || needsCode)
    return (
      <Link to="/profile#account" className="inline-flex items-center gap-1.5 rounded-full bg-warn/15 px-2.5 py-1 text-xs font-semibold text-warn">
        <CloudOff className="size-3.5" aria-hidden /> {ended ? 'Sign in again' : 'Type your code'}
      </Link>
    )
  if (cloudConfigured && session && pending > 0)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-2.5 py-1 text-xs font-semibold text-silver-200" role="status">
        <RefreshCw className="size-3.5" aria-hidden /> {pending} to sync
      </span>
    )
  return null
}

function Avatar() {
  const p = useProfile()
  const initials = (p.fullName || 'Golfer').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()
  return (
    <Link to="/profile" aria-label="Profile and settings" className="grid size-9 place-items-center rounded-full border border-white/15 bg-gradient-to-b from-ink-700 to-ink-850 text-xs font-bold text-silver-100">
      {initials}
    </Link>
  )
}

export default function AppShell() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { recovery } = useAuth()
  // A password reset link that lands anywhere else still opens Profile, where the new password is set.
  const sentToProfile = useRef(false)
  useEffect(() => {
    if (!recovery || sentToProfile.current) return
    sentToProfile.current = true
    if (pathname !== '/profile') navigate('/profile')
  }, [recovery, pathname, navigate])
  useNoticeRunner()
  useProRunner()
  const { count } = useNotices()
  const main = useRef<HTMLElement>(null)
  // Start each screen at the top, like a native app.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  const moreActive = moreNav.some(n => pathname.startsWith(n.to)) || pathname === '/more'

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-ink-950">
        Skip to content
      </a>

      {/* Desktop / tablet landscape side rail */}
      <aside className="chrome-dark sticky top-0 hidden h-dvh flex-col border-r border-white/[0.06] bg-ink-950 px-4 py-6 md:flex">
        <Link to="/" className="mb-8 flex items-center gap-3 px-2">
          <img src={logo} alt="" className="size-10 rounded-[10px] ring-1 ring-white/15" />
          <div>
            <div className="text-base font-bold tracking-[0.02em] text-white">NGShot</div>
            <div className="text-[10px] font-medium uppercase tracking-[0.3em] text-silver-400">Golf performance</div>
          </div>
        </Link>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {desktopNav.map(n => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                cx('flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition', isActive ? 'bg-white/[0.08] text-white' : 'text-silver-400 hover:bg-white/[0.04] hover:text-silver-100')
              }
            >
              <n.icon className="size-[18px]" aria-hidden />
              {n.label}
              {n.to === '/coaching' && <NewBadge count={count} className="ml-auto" />}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto px-2 text-[11px] uppercase tracking-[0.3em] text-silver-500">Feel The Motion</div>
      </aside>

      <div className="min-w-0">
        {/* Top bar */}
        <header className="chrome-dark pt-safe sticky top-0 z-30 border-b border-white/[0.05] bg-ink-950">
          <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
            <Link to="/" className="flex items-center gap-2.5 md:invisible" aria-label="NGShot home">
              <img src={logo} alt="" className="size-8 rounded-lg ring-1 ring-white/15" />
              <span className="text-[15px] font-bold tracking-[0.02em] text-white">NGShot</span>
            </Link>
            <div className="flex items-center gap-2.5">
              <StatusChip />
              <Avatar />
            </div>
          </div>
        </header>

        <main id="main" ref={main} className="mx-auto max-w-3xl px-4 pb-32 pt-5 md:pb-12">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      <nav aria-label="Main" className="chrome-dark pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.07] bg-ink-950/95 backdrop-blur-xl md:hidden">
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {mobileNav.map(n => {
            const active = n.to === '/more' ? moreActive : n.to === '/' ? pathname === '/' : pathname.startsWith(n.to) || (n.to === '/scorecard' && pathname.startsWith('/round'))
            return (
              <li key={n.to}>
                <Link to={n.to} aria-current={active ? 'page' : undefined} className={cx('flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium', active ? 'text-white' : 'text-silver-500')}>
                  <span className={cx('relative grid h-7 w-12 place-items-center rounded-full transition', active && 'bg-white/[0.1]')}>
                    <n.icon className="size-[20px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
                    {n.to === '/more' && <NewBadge count={count} className="absolute -right-0.5 -top-1" />}
                  </span>
                  {n.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      <UpdateToast />
    </div>
  )
}
