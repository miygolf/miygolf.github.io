import { AlertTriangle, LocateFixed, LocateOff, Satellite } from 'lucide-react'
import type { GeoFix, GeoStatus } from '../hooks/useGeolocation'
import { greenDistances, hasGreen } from '../lib/geo'
import { fromMetres, unitShort } from '../lib/units'
import type { GreenGeo, Units } from '../lib/types'
import { isIOS } from '../lib/platform'
import { Button, cx } from './ui'

/** Explains the GPS state and how to fix it. Returns null when GPS is working. */
export function GpsStatus({ status, stale, fix, onStart }: { status: GeoStatus; stale: boolean; fix: GeoFix | null; onStart: () => void }) {
  if (status === 'active' && fix && !stale) {
    const weak = fix.accuracy > 25
    return (
      <div className={cx('flex items-center gap-2 text-xs', weak ? 'text-warn' : 'text-silver-400')} role="status">
        {weak ? <AlertTriangle className="size-3.5" aria-hidden /> : <Satellite className="size-3.5" aria-hidden />}
        GPS {weak ? 'weak' : 'on'} · accurate to ±{Math.round(fix.accuracy)} m{weak ? ' — distances may be off' : ''}
      </div>
    )
  }
  const box = (icon: React.ReactNode, title: string, body: string, action?: React.ReactNode) => (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5" role="status">
      <div className="flex gap-3">
        <span className="mt-0.5 text-silver-300">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-white">{title}</div>
          <p className="mt-0.5 text-sm text-silver-400">{body}</p>
          {action && <div className="mt-3">{action}</div>}
        </div>
      </div>
    </div>
  )
  const startBtn = (label: string) => <Button variant="primary" className="h-10" onClick={onStart}><LocateFixed className="size-4" aria-hidden /> {label}</Button>
  switch (status) {
    case 'idle':
      return box(<LocateFixed className="size-5" />, 'Turn on GPS', 'Distances use your phone’s location. It is only used on this phone while the app is open.', startBtn('Turn on GPS'))
    case 'asking':
      return box(<LocateFixed className="size-5 animate-pulse" />, 'Finding your position…', 'If your phone asks, tap Allow. Outdoors with a clear sky works best.')
    case 'denied':
      return box(<LocateOff className="size-5" />, 'Location is blocked', isIOS ? 'On iPhone: Settings → Privacy & Security → Location Services → Safari Websites → While Using the App. Then try again.' : 'In Chrome tap the icon next to the address (or ⋮ → Settings → Site settings → Location) and allow this site. Then try again.', startBtn('Try again'))
    case 'timeout':
    case 'unavailable':
      return box(<AlertTriangle className="size-5" />, 'No GPS signal yet', 'Make sure Location is on in your phone settings and move to open sky.', startBtn('Try again'))
    case 'unsupported':
      return box(<LocateOff className="size-5" />, 'GPS not available', 'This browser cannot share your location. Use Chrome or Safari on your phone.')
    case 'insecure':
      return box(<LocateOff className="size-5" />, 'GPS needs a secure link', 'Open the app from its https:// address to use GPS.')
    default:
      return stale ? box(<AlertTriangle className="size-5" />, 'GPS paused', 'Your last position is more than 30 seconds old.', startBtn('Refresh GPS')) : null
  }
}

/** Front / middle / back numbers. Shows dashes, never guesses, when data is missing. */
export function GreenNumbers({ fix, stale, green, units, compact }: { fix: GeoFix | null; stale: boolean; green: GreenGeo | undefined; units: Units; compact?: boolean }) {
  const live = fix && !stale
  const d = live ? greenDistances(fix, green) : { front: null, middle: null, back: null }
  const show = (m: number | null) => (m == null ? '—' : String(Math.round(fromMetres(m, units))))
  const far = d.middle != null && d.middle > 1500
  return (
    <div>
      <div className="grid grid-cols-3 gap-2 text-center" aria-live="polite">
        {(['front', 'middle', 'back'] as const).map(k => (
          <div key={k} className={cx('rounded-xl bg-ink-850 py-2.5', k === 'middle' && 'bg-gradient-to-b from-ink-700 to-ink-800')}>
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-silver-400">{k}</div>
            <div className={cx('tabular font-bold leading-tight text-white', k === 'middle' ? (compact ? 'text-3xl' : 'text-5xl') : compact ? 'text-xl' : 'text-3xl')}>{show(d[k])}</div>
            <div className="text-[10px] text-silver-500">{unitShort(units)}</div>
          </div>
        ))}
      </div>
      {!hasGreen(green) && <p className="mt-2 text-xs text-silver-400">No green location for this hole yet — add it on the GPS screen.</p>}
      {far && <p className="mt-2 text-xs text-warn">You are {(d.middle! / 1000).toFixed(1)} km from this green — are you on this hole?</p>}
    </div>
  )
}
