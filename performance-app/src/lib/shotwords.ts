import { fmtSg, greenUnit, toGreenUnit, type SgWhy } from './sg'
import { formatDistance, fromMetres, unitShort } from './units'
import type { Lie, TrackedShot, Units } from './types'

/** A distance to the hole in the unit golfers use there: feet (or metres with a decimal) on the green. */
export const toHole = (m: number, lie: Lie | null, units: Units) =>
  lie === 'G' ? `${units === 'yards' ? Math.round(toGreenUnit(m, units)) : toGreenUnit(m, units).toFixed(1).replace(/\.0$/, '')} ${greenUnit(units)}` : `${Math.round(fromMetres(m, units))} ${unitShort(units)}`

export const showDist = (s: Pick<TrackedShot, 'lie' | 'dist'>, units: Units) => (s.dist == null ? '?' : toHole(s.dist, s.lie, units))

/** "12 yd right", or null when it was close to the line. */
export const sideText = (m: number | null, units: Units) => (m == null || Math.abs(m) < 3 ? null : `${formatDistance(Math.abs(m), units)} ${m > 0 ? 'right' : 'left'}`)

/** The sum behind a shot's strokes gained, in words. */
export function whyText(w: SgWhy) {
  const n = (x: number) => x.toFixed(2)
  const who = w.bench === 'tour' ? 'A tour player' : 'A typical 8–16 handicapper'
  return `${who} needs ${n(w.before)} shots from there on average${w.after ? `, and ${n(w.after)} from where the ball finished` : ', and it went in'}. This took ${w.pen ? `1 shot and ${w.pen} penalty` : '1 shot'}, so it is ${fmtSg(w.sg, 2)}.`
}
