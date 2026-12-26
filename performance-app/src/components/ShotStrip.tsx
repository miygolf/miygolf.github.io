import { clubLabel } from '../lib/clubs'
import { fmtSg, lieName } from '../lib/sg'
import type { ShotRow } from '../lib/shots'
import type { Club, Units } from '../lib/types'
import { showDist } from '../lib/shotwords'

const W = 340
const H = 92
const X0 = 16
const X1 = 312
const GROUND = 66
const GAP = 19

/** How a shot did, as a colour. The signed number stands beside it wherever it matters. */
export const toneOf = (sg: number | null) => (sg == null ? 'var(--color-silver-400)' : sg >= 0.1 ? 'var(--color-good)' : sg <= -0.1 ? 'var(--color-bad)' : 'var(--color-silver-400)')

/**
 * The whole hole in one line, tee on the left and flag on the right. Works without a map.
 * A sketch, not to scale: the short game is stretched so putts can be told apart.
 */
export default function ShotStrip({ rows, bag, units, selected, onSelect, upTo }: { rows: ShotRow[]; bag: Club[]; units: Units; selected?: number | null; onSelect?: (i: number) => void; upTo?: number }) {
  const known = rows.filter(r => r.shot.dist != null)
  if (!known.length) return null
  const max = Math.max(...known.map(r => r.shot.dist!))
  const x = known.map(r => X0 + (1 - Math.sqrt(r.shot.dist! / max)) * (X1 - X0))
  // Keep the order of play readable: each ball stands clear of the next one and of the flag.
  for (let i = x.length - 1; i >= 0; i--) x[i] = Math.min(x[i], (i === x.length - 1 ? X1 + 2 : x[i + 1]) - GAP)
  if (x[0] < X0) {
    const k = (X1 - GAP - X0) / Math.max(1, x[x.length - 1] - x[0])
    const from = x[0]
    x.forEach((v, i) => (x[i] = X0 + (v - from) * k))
  }
  const shown = known.filter((_, i) => upTo == null || i <= upTo)
  const label = known.map(r => `${r.i + 1}: ${lieName(r.shot.lie)} ${showDist(r.shot, units)}${r.sg != null ? `, ${fmtSg(r.sg, 2)}` : ''}`).join('; ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full select-none" role="img" aria-label={`Shots on this hole. ${label}`}>
      <path d={`M6,${GROUND}H${W - 6}`} stroke="var(--color-ink-600)" strokeWidth={1} />
      <g transform={`translate(${X1},${GROUND})`}>
        <ellipse rx={6} ry={2.2} fill="var(--color-silver-400)" />
        <path d="M0,0V-30" stroke="var(--color-silver-300)" strokeWidth={1.8} />
        <path d="M0,-30L14,-25L0,-20Z" fill="var(--color-bad)" />
      </g>
      {shown.map((r, i) => {
        const end = known[i + 1] ? x[i + 1] : r.holed ? X1 : null
        const part = upTo == null ? 1 : Math.min(1, upTo - i)
        if (end == null || part <= 0) return null
        const dx = end - x[i]
        const putt = r.shot.lie === 'G'
        const top = putt ? 0 : Math.min(46, 10 + Math.abs(dx) * 0.34)
        const mid = (x[i] + end) / 2
        const club = !putt && r.shot.club ? clubLabel(bag, r.shot.club) : ''
        const fly = { x: x[i] + dx * part, y: GROUND - 4 * top * part * (1 - part) }
        return (
          <g key={r.i}>
            <path d={putt ? `M${x[i]},${GROUND}H${end}` : `M${x[i]},${GROUND}Q${mid},${GROUND - top * 2} ${end},${GROUND}`} fill="none" stroke={toneOf(r.sg)} strokeWidth={2} pathLength={part < 1 ? 1 : undefined} strokeDasharray={part < 1 ? `${part} 2` : putt ? '2 4' : undefined} strokeLinecap={part < 1 ? 'butt' : 'round'} />
            {part < 1 && <circle cx={fly.x} cy={fly.y} r={4} fill="var(--color-white)" />}
            {club && dx > 34 && part === 1 && (
              <text x={mid} y={GROUND - top - 5} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--color-silver-300)">
                {club}
              </text>
            )}
          </g>
        )
      })}
      {shown.map((r, i) => (
        <g key={r.i} onClick={() => onSelect?.(r.i)} style={{ cursor: onSelect ? 'pointer' : undefined }}>
          <rect x={x[i] - GAP / 2} y={GROUND - 20} width={GAP} height={44} fill="transparent" />
          <circle cx={x[i]} cy={GROUND} r={8.5} fill={selected === r.i ? 'var(--color-white)' : 'var(--color-ink-900)'} stroke={selected === r.i ? 'var(--color-white)' : toneOf(r.sg)} strokeWidth={2} />
          <text x={x[i]} y={GROUND + 3.8} textAnchor="middle" fontSize={10.5} fontWeight={700} fill={selected === r.i ? 'var(--color-ink-950)' : 'var(--color-white)'}>
            {r.i + 1}
          </text>
          {r.shot.pen ? (
            <text x={x[i]} y={GROUND + 21} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="var(--color-warn)">
              +{r.shot.pen}
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  )
}
