import { useCallback, useEffect, useRef, useState } from 'react'

export type GeoStatus = 'idle' | 'asking' | 'active' | 'denied' | 'unavailable' | 'timeout' | 'unsupported' | 'insecure'

export interface GeoFix {
  lat: number
  lng: number
  accuracy: number
  at: number
}

/** '1' = the player had GPS on, '0' = the player said no: then it is not asked again by itself. */
const KEY = 'miy.gpsOn'
/** Some phones never answer at all. After this long the screen says so (milliseconds). */
const PATIENCE = 25000

/** Beyond this the distances may be off (metres). */
export const WEAK = 25
/** Beyond this a yardage would be made up: Android's "approximate location" is hundreds of metres out. */
export const ROUGH = 100

/** The position, only when it is fresh and good enough to measure from. */
export const exact = (g: { fix: GeoFix | null; stale: boolean }) => (g.fix && !g.stale && g.fix.accuracy <= ROUGH ? g.fix : null)

/**
 * Live GPS position from the phone. Nothing is ever estimated: if there is no
 * fix, `fix` is null and the screen says why.
 *
 * `ask`: this screen is about the player's position, so ask for it without waiting for a tap.
 */
export function useGeolocation(ask = false) {
  const [status, setStatus] = useState<GeoStatus>(() =>
    !('geolocation' in navigator) ? 'unsupported' : !window.isSecureContext ? 'insecure' : 'idle',
  )
  const [fix, setFix] = useState<GeoFix | null>(null)
  const watch = useRef<number | null>(null)
  const paused = useRef(false)
  /** When the app came back to the screen: a position from before that is where the player was, not is. */
  const [since, setSince] = useState(0)

  const stop = useCallback(() => {
    if (watch.current != null) navigator.geolocation.clearWatch(watch.current)
    watch.current = null
  }, [])

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) return setStatus('unsupported')
    if (!window.isSecureContext) return setStatus('insecure')
    stop()
    setStatus(s => (s === 'active' ? s : 'asking'))
    localStorage.setItem(KEY, '1')
    watch.current = navigator.geolocation.watchPosition(
      p => {
        setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: p.timestamp })
        setStatus('active')
      },
      err => {
        if (err.code === err.PERMISSION_DENIED) {
          localStorage.setItem(KEY, '0')
          setStatus('denied')
          stop()
        } else setStatus(err.code === err.TIMEOUT ? 'timeout' : 'unavailable')
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    )
  }, [stop])

  // Turn GPS on by itself. iPhones answer "prompt" on every visit, also when the player allowed it before, so
  // waiting for "granted" would leave GPS off there without a word.
  useEffect(() => {
    let cancelled = false
    let perm: PermissionStatus | undefined
    const auto = async () => {
      perm = await navigator.permissions?.query({ name: 'geolocation' as PermissionName }).catch(() => undefined)
      if (cancelled) return
      const apply = () => {
        const before = localStorage.getItem(KEY)
        if (perm?.state === 'denied') {
          if (ask || before) setStatus(s => (s === 'unsupported' || s === 'insecure' ? s : 'denied'))
        } else if (watch.current == null && (before === '1' || (perm?.state === 'granted' ? ask || before === '0' : ask && before == null))) {
          // Opened in the background: it starts when the player looks at it.
          if (document.visibilityState === 'hidden') paused.current = true
          else start()
        }
      }
      apply()
      // Allowed in the phone's settings meanwhile: no need to tap anything here.
      if (perm) perm.onchange = apply
    }
    void auto()
    return () => {
      cancelled = true
      if (perm) perm.onchange = null
    }
  }, [ask, start])
  useEffect(() => stop, [stop])

  useEffect(() => {
    if (status !== 'asking') return
    const t = setTimeout(() => setStatus('timeout'), PATIENCE)
    return () => clearTimeout(t)
  }, [status])

  // Battery: let GPS rest while the app is in the background, and get a fresh position on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'hidden') {
        if (watch.current != null) {
          stop()
          paused.current = true
        }
      } else if (paused.current) {
        paused.current = false
        // A few seconds of slack: the phone's own clock marks the position.
        setSince(Date.now() - 3000)
        start()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [start, stop])

  // A fix older than 30 s is no longer "live".
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [])
  /** Seconds since the last position. */
  const age = fix ? Math.max(0, Math.round((now - fix.at) / 1000)) : 0
  const stale = age > 30 || (!!fix && fix.at < since)

  // Some phones go quiet after a while. Ask again by itself, every half minute.
  const nudge = stale ? Math.floor(age / 30) : 0
  useEffect(() => {
    if (nudge && watch.current != null && document.visibilityState === 'visible') start()
  }, [nudge, start])

  return { status, fix, stale, age, start, stop }
}
