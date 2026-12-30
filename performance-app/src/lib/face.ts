import { distance, greenDistances } from './geo'
import { WEAK, whereOn, type GeoFix } from './position'
import { fromMetres, unitShort } from './units'
import { otherHole } from './rounds'
import type { CourseHole, LatLng, Units } from './types'

export interface FaceInput {
  gps: { fix: GeoFix | null; stale: boolean; age: number; status: string }
  /** This round is on a course from the map. */
  mapped: boolean
  ch: CourseHole | undefined
  /** Today's pin, when the player set one. */
  flag: LatLng | null
  units: Units
  /** The holes being played in order, and which one is on screen. */
  order: (CourseHole | undefined)[]
  idx: number
}

/**
 * What a watch may show for one hole: the distances and the one line above them. Used by the watch page and by the
 * Wear OS app, so neither can show a number the other would not.
 */
export function face({ gps, mapped, ch, flag, units, order, idx }: FaceInput) {
  const { live, pos, onHole, rough, from, mid } = whereOn(gps, ch)
  const n = (m: number | null) => (m == null ? '–' : String(Math.round(fromMetres(m, units))))
  const goal = flag ?? mid
  // Off the course the tee distance is shown, greyed. While the watch is still looking there is no number to be mistaken for a live one.
  const at = onHole || pos ? from : null
  const green = at ? greenDistances(at, ch?.green) : { front: null, middle: null, back: null }
  const main = at && goal ? distance(at, goal) : null
  const away = pos && !onHole && goal ? distance(pos, goal) : null
  const lost = !pos && !rough && gps.status !== 'asking' && gps.status !== 'active'
  const say = !mapped ? 'No map for this round'
    : lost ? (gps.status === 'denied' ? 'Location is off' : gps.status === 'timeout' || gps.status === 'idle' ? 'No GPS yet' : 'No GPS here')
    : rough ? 'GPS too rough'
    : !pos ? 'Finding you…'
    : away != null ? `You are ${away < 1000 ? `${n(away)} ${unitShort(units)}` : `${(away / 1000).toFixed(away < 100_000 ? 1 : 0)} km`} away`
    : !live ? `${gps.age < 90 ? `${gps.age} s` : `${Math.round(gps.age / 60)} min`} ago`
    : live.accuracy > WEAK ? `±${n(live.accuracy)} ${unitShort(units)}`
    : !goal ? 'No green on the map'
    : `${flag ? 'Pin' : 'Middle'} · ${unitShort(units)}`
  // Walked on without tapping? Offer the hole, never switch by itself. On the way from the last green to the tee it stays quiet.
  const other = otherHole(live, order, idx)
  return {
    live,
    say,
    /** Tapping the line starts the GPS again. */
    lost,
    calm: !!live && onHole && live.accuracy <= WEAK && !!goal,
    faint: away != null || !live,
    main: n(main),
    front: n(green.front),
    back: n(green.back),
    spoken: main == null ? 'No distance' : `${n(main)} ${units} to the ${flag ? 'pin' : 'middle of the green'}`,
    goal,
    jump: other != null && other !== idx - 1 ? other : null,
    /** Good enough to keep this spot as the middle of the green. */
    canSave: !!live && live.accuracy <= 15 && mapped && !!ch,
  }
}
