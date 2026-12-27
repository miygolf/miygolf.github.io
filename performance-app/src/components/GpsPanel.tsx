import { AlertTriangle, LocateFixed, LocateOff, Satellite } from 'lucide-react'
import type { GeoFix, GeoStatus } from '../hooks/useGeolocation'
import { ROUGH, WEAK } from '../hooks/useGeolocation'
import { installed, isIOS } from '../lib/platform'
import { Button, cx } from './ui'

/** On an iPhone every browser has its own line in the settings. */
const IOS_PLACE = `Settings → Privacy & Security → Location Services → ${/CriOS/.test(navigator.userAgent) ? 'Chrome' : 'Safari Websites'}`

/** Beating green while the phone's position is fresh, still and grey when it is an old one. */
export const LiveDot = ({ on }: { on: boolean }) => (
  <span className="relative inline-flex size-2.5 shrink-0" role="img" aria-label={on ? 'Live' : 'Old position'}>
    {on && <span className="absolute inset-0 rounded-full bg-good opacity-75 motion-safe:animate-ping" />}
    <span className={cx('relative size-2.5 rounded-full', on ? 'bg-good' : 'bg-silver-400')} />
  </span>
)

/** Explains the GPS state and how to fix it. Returns null when GPS is working. */
export function GpsStatus({ status, stale, fix, onStart }: { status: GeoStatus; stale: boolean; fix: GeoFix | null; onStart: () => void }) {
  if (status === 'active' && fix && !stale) {
    if (fix.accuracy > ROUGH)
      return (
        <div className="rounded-xl border border-warn/40 bg-warn/10 p-3.5 text-sm" role="status">
          <p className="font-semibold text-white">Your position is only accurate to ±{Math.round(fix.accuracy)} m</p>
          <p className="mt-0.5 text-silver-300">Too rough for yardages. {isIOS ? `${IOS_PLACE} → turn on Precise Location.` : 'Phone Settings → Apps → Chrome → Permissions → Location → turn on “Use precise location”.'} Under trees or indoors, wait a moment in the open.</p>
        </div>
      )
    const weak = fix.accuracy > WEAK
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
      return box(<LocateFixed className="size-5" />, 'Turn on GPS', 'Until then the distances are from the tee, not from you. Your location is only used while the app is open.', startBtn('Turn on GPS'))
    case 'asking':
      return box(<LocateFixed className="size-5 animate-pulse" />, 'Finding your position…', 'If your phone asks, tap Allow. Outdoors with a clear sky works best.')
    case 'denied':
      return box(<LocateOff className="size-5" />, 'Location is blocked', isIOS ? `On iPhone: ${IOS_PLACE} → While Using the App. Then try again.` : installed() ? 'Hold the NGShot icon on your home screen → App info → Permissions → Location → Allow. If it is not there: Chrome → ⋮ → Settings → Site settings → Location. Then try again.' : 'In Chrome tap the icon next to the address (or ⋮ → Settings → Site settings → Location) and allow this site. Then try again.', startBtn('Try again'))
    case 'timeout':
    case 'unavailable':
      return box(<AlertTriangle className="size-5" />, 'No GPS signal yet', isIOS ? `Check that Location Services is on and allowed (${IOS_PLACE}), and move to open sky.` : 'Make sure Location is on in your phone settings and move to open sky.', startBtn('Try again'))
    case 'unsupported':
      return box(<LocateOff className="size-5" />, 'GPS not available', 'This browser cannot share your location. Use Chrome or Safari on your phone.')
    case 'insecure':
      return box(<LocateOff className="size-5" />, 'GPS needs a secure link', 'Open the app from its https:// address to use GPS.')
    default:
      return stale ? box(<AlertTriangle className="size-5" />, 'GPS signal lost', 'Distances are from your last position. The app keeps trying.', startBtn('Refresh GPS')) : null
  }
}
