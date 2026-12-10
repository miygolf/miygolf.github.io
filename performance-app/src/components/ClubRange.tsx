import type { ClubStat } from '../lib/clubs'
import { fromMetres, unitShort } from '../lib/units'
import type { Units } from '../lib/types'

/**
 * One club's spread: a thin line from shortest to longest shot, a thicker
 * bar for the middle half, and a dot at the typical (median) distance.
 * All clubs share one scale (`max`) so they can be compared down the list.
 */
export default function ClubRange({ stat, max, units, name }: { stat: ClubStat; max: number; units: Units; name: string }) {
  const x = (m: number) => `${Math.min(100, (m / max) * 100)}%`
  const u = (m: number) => Math.round(fromMetres(m, units))
  const label = `${name}: typical ${u(stat.median)} ${unitShort(units)}, middle half ${u(stat.low)}–${u(stat.high)}, longest ${u(stat.longest)}, from ${stat.count} shot${stat.count === 1 ? '' : 's'}`
  return (
    <div className="relative h-5" role="img" aria-label={label} title={label}>
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/[0.06]" />
      <div className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-silver-500" style={{ left: x(stat.shortest), width: `calc(${x(stat.longest)} - ${x(stat.shortest)})` }} />
      <div className="absolute top-1/2 h-2 -translate-y-1/2 rounded bg-silver-300" style={{ left: x(stat.low), width: `max(4px, calc(${x(stat.high)} - ${x(stat.low)}))` }} />
      <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink-900 bg-white" style={{ left: x(stat.median) }} />
    </div>
  )
}
