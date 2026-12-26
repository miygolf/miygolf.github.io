import { useCallback, useEffect, useRef, useState } from 'react'

export type GeoStatus = 'idle' | 'asking' | 'active' | 'denied' | 'unavailable' | 'timeout' | 'unsupported' | 'insecure'

export interface GeoFix {
  lat: number
  lng: number
  accuracy: number
  at: number
}

const KEY = 'miy.gpsOn'

/** Beyond this the distances may be off (metres). */
export const WEAK = 25
/** Beyond this a yardage would be made up: Android's "approximate location" is hundreds of metres out. */
export const ROUGH = 100

/** The position, only when it is fresh and good enough to measure from. */
export const exact = (g: { fix: GeoFix | null; stale: boolean }) => (g.fix && !g.stale && g.fix.accuracy <= ROUGH ? g.fix : null)

/**
 * Live GPS position from the phone. Nothing is ever estimated: if there is no
 * fix, `fix` is null and the screen says why.
 */
export function useGeolocation() {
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
          localStorage.removeItem(KEY)
          setStatus('denied')
          stop()
        } else setStatus(err.code === err.TIMEOUT ? 'timeout' : 'unavailable')
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    )
  }, [stop])

  // Turn GPS back on by itself if the player allowed it before.
  useEffect(() => {
    let cancelled = false
    const auto = async () => {
      if (localStorage.getItem(KEY) !== '1') return
      try {
        const perm = await navigator.permissions?.query({ name: 'geolocation' as PermissionName })
        if (!cancelled && (!perm || perm.state === 'granted')) start()
        if (!cancelled && perm?.state === 'denied') setStatus('denied')
      } catch {
        if (!cancelled) start()
      }
    }
    void auto()
    return () => {
      cancelled = true
      stop()
    }
  }, [start, stop])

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
