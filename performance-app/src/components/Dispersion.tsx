import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDistance, fromMetres, toMetres, unitShort } from '../lib/units'
import { sideText } from '../lib/shotwords'
import { shortDate } from './RoundList'
import { median, type ClubRow, type LabShot } from '../lib/shotlab'
import type { Units } from '../lib/types'

const W = 330

/**
 * Where one club's shots finish, seen from above: up is longer, the line is where they were aimed.
 * Both directions share one scale, so the pattern has its real shape.
 */
export default function Dispersion({ row, name, units }: { row: ClubRow; name: string; units: Units }) {
  const [sel, setSel] = useState<LabShot | null>(null)
  const pts = row.spread
  if (!pts.length) return null
  const step = toMetres(25, units)
  const lens = pts.map(p => p.length)
  const mid = median(lens)!
  let lo = Math.floor((Math.min(...lens) - 6) / step) * step
  let hi = Math.ceil((Math.max(...lens) + 6) / step) * step
  if (hi - lo < step * 2) hi += step
  lo = Math.max(0, lo)
  const half = Math.max(toMetres(20, units), ...pts.map(p => Math.abs(p.side) * 1.15))
  // One scale for both directions; a long thin pattern is held to a height that fits a phone.
  const k = Math.min((W - 70) / 2 / half, 300 / (hi - lo))
  const H = (hi - lo) * k + 34
  const cx = W / 2 + 12
  const x = (m: number) => cx + m * k
  const y = (m: number) => 14 + (hi - m) * k
  const lines: number[] = []
  for (let m = lo; m <= hi + 0.01; m += step) lines.push(m)
  const w = row.wide
  const spread = pts.length >= 5 ? Math.sqrt(lens.reduce((n, v) => n + (v - mid) ** 2, 0) / (lens.length - 1)) : null
  const text = [
    `Typical ${formatDistance(mid, units)}`,
    w != null ? `about two thirds finish within ${formatDistance(w, units)} left or right of the middle` : null,
    row.bias != null && pts.length >= 5 ? (sideText(row.bias, units) ? `the middle is ${sideText(row.bias, units)} of the line` : 'the middle is on the line') : null,
  ].filter(Boolean).join(', ')
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`${name}: ${pts.length} measured shots. ${text}.`}>
        {lines.map(m => (
          <g key={m}>
            <path d={`M34,${y(m)}H${W - 6}`} stroke="var(--color-white)" strokeOpacity={0.08} />
            <text x={28} y={y(m) + 3.5} textAnchor="end" fontSize={10} fill="var(--color-silver-500)" className="tabular">{Math.round(fromMetres(m, units))}</text>
          </g>
        ))}
        <path d={`M${cx},${y(hi)}V${y(lo)}`} stroke="var(--color-silver-400)" strokeDasharray="4 4" />
        <text x={x(-half) + 2} y={H - 4} fontSize={10} fill="var(--color-silver-500)">left</text>
        <text x={cx} y={H - 4} textAnchor="middle" fontSize={10} fill="var(--color-silver-500)">aim</text>
        <text x={x(half) - 2} y={H - 4} textAnchor="end" fontSize={10} fill="var(--color-silver-500)">right</text>
        {w != null && spread != null && <ellipse cx={x(row.bias!)} cy={y(mid)} rx={Math.max(6, w * k)} ry={Math.max(6, spread * k)} fill="var(--color-silver-400)" fillOpacity={0.14} stroke="var(--color-silver-400)" strokeOpacity={0.5} />}
        {pts.map((p, i) => (
          <g key={i} onClick={() => setSel(p.shot === sel ? null : p.shot)} className="cursor-pointer">
            <circle cx={x(p.side)} cy={y(p.length)} r={14} fill="transparent" />
            <circle cx={x(p.side)} cy={y(p.length)} r={sel === p.shot ? 6.5 : 4.5} fill={sel === p.shot ? 'var(--color-white)' : 'var(--color-silver-300)'} stroke="var(--color-ink-900)" strokeWidth={2}>
              <title>{`${formatDistance(p.length, units)}${sideText(p.side, units) ? `, ${sideText(p.side, units)}` : ', on line'}`}</title>
            </circle>
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 text-xs text-silver-400">
        {sel ? (
          <Link to={`/rounds/${sel.roundId}/shots?hole=${sel.hole}`} className="font-medium text-silver-200 underline underline-offset-2">
            {formatDistance(sel.length, units)}{sideText(sel.side, units) ? `, ${sideText(sel.side, units)}` : ', on line'} · hole {sel.hole}, {shortDate(sel.playedAt)}
          </Link>
        ) : (
          <>{text}. {pts.length < 5 ? 'Five shots show the first pattern.' : 'Tap a dot to see the shot.'} Lengths in {unitShort(units)}.</>
        )}
      </figcaption>
    </figure>
  )
}
