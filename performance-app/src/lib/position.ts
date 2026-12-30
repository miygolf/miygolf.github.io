import { distance, distanceToLine, greenCenter } from './geo'
import type { CourseHole, LatLng } from './types'

export interface GeoFix {
  lat: number
  lng: number
  accuracy: number
  at: number
}

/** Beyond this the distances may be off (metres). */
export const WEAK = 25
/** Beyond this a yardage would be made up: Android's "approximate location" is hundreds of metres out. */
export const ROUGH = 100
/** Further from the hole than this, the player is not on it: plan from the tee instead. */
export const ON_HOLE = 350
/** How long the last position is still shown (marked as old) when the GPS signal is lost, in seconds. */
export const KEEP = 300

type Reading = { fix: GeoFix | null; stale: boolean; age: number }

/** The position, only when it is fresh and good enough to measure from. */
export const exact = (g: { fix: GeoFix | null; stale: boolean }) => (g.fix && !g.stale && g.fix.accuracy <= ROUGH ? g.fix : null)

/** Where the player is, seen from one hole: what may be measured from, on the phone and on the watch alike. */
export function whereOn(gps: Reading, ch: CourseHole | undefined) {
  const mid = greenCenter(ch?.green)
  const tee: LatLng | null = ch?.line?.[0] ?? null
  /** Fresh and good enough to measure from. */
  const live = exact(gps)
  // When the signal goes quiet the last position stays, marked as old: never a silent jump to the tee.
  const pos = live ?? (gps.fix && gps.stale && gps.age < KEEP && gps.fix.accuracy <= ROUGH ? gps.fix : null)
  const offBy = (p: LatLng | null) => (p ? Math.min(ch?.line ? distanceToLine(p, ch.line) : Infinity, mid ? distance(p, mid) - 250 : Infinity) : Infinity)
  // On a hole with no map at all, the player's position is still worth showing.
  const onHole = !!pos && (offBy(pos) <= ON_HOLE || (!ch?.line && !mid))
  // Too rough to measure from, and the player may well be on the hole: show no yardage instead of a made-up one.
  const rough = !!gps.fix && gps.age < KEEP && gps.fix.accuracy > ROUGH && offBy(gps.fix) - gps.fix.accuracy <= ON_HOLE
  const from: LatLng | null = onHole ? pos : rough ? null : tee
  return { live, pos, onHole, rough, from, mid, tee }
}

/** One quick position, for finding the courses around the player. */
export function getPosition(): Promise<GeolocationPosition> {
  return new Promise((res, rej) => {
    if (!('geolocation' in navigator)) return rej(new Error('This device does not give its location to the browser.'))
    navigator.geolocation.getCurrentPosition(res, e => rej(new Error(e.code === e.PERMISSION_DENIED ? 'Location is blocked. Allow location for this site in the browser settings, or search by name.' : 'Could not get your location. Try again outside, or search by name.')), { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 })
  })
}
