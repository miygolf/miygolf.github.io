import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { niceTicks } from '../lib/analytics'
import { Card } from './ui'

export interface TrendPoint {
  key: string
  y: number | null
  /** Short x label, e.g. "3 Dec". */
  label: string
  /** Full tooltip text for this round. */
  tip: string
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    setW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

const H = 176
const PAD = { top: 14, right: 44, bottom: 24, left: 42 }

/**
 * One measure over the rounds, oldest on the left. A single neutral series,
 * so no legend: the title names it. The latest value is labelled at the
 * line's end; a dashed line marks the average. Tap, drag or use the arrow
 * keys to read each round in the readout above the plot (it never covers the line). The numbers are also in a table below.
 */
export default function TrendChart({
  title,
  note,
  points,
  format,
  domain,
  average,
  column,
}: {
  title: string
  note?: string
  points: TrendPoint[]
  format: (n: number) => string
  domain?: [number, number]
  average?: number | null
  /** Table heading for the value column. */
  column: string
}) {
  const [wrap, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const titleId = useId()
  const values = points.map(p => p.y).filter((v): v is number => v != null)

  const w = Math.max(width, 200)
  const iw = w - PAD.left - PAD.right
  const ih = H - PAD.top - PAD.bottom
  const ticks = values.length ? niceTicks(domain?.[0] ?? Math.min(...values), domain?.[1] ?? Math.max(...values), 3) : [0, 1]
  const lo = ticks[0]
  const hi = ticks[ticks.length - 1]
  const x = (i: number) => PAD.left + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw)
  const y = (v: number) => PAD.top + ih - ((v - lo) / (hi - lo || 1)) * ih

  // Break the line where a round has no value for this measure.
  let d = ''
  let pen = false
  points.forEach((p, i) => {
    if (p.y == null) {
      pen = false
      return
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`
    pen = true
  })

  const lastIdx = points.map(p => p.y != null).lastIndexOf(true)
  const first = values[0]
  const last = values[values.length - 1]
  const summary = values.length
    ? `${title}, ${values.length} round${values.length === 1 ? '' : 's'}, oldest first: from ${format(first)} to ${format(last)}${average != null ? `, average ${format(average)}` : ''}.`
    : `${title}: no data in these rounds.`

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * w
    let best = 0
    points.forEach((_, i) => {
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i
    })
    setActive(best)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const step = e.key === 'ArrowRight' ? 1 : -1
      setActive(a => Math.min(points.length - 1, Math.max(0, (a ?? (step > 0 ? -1 : points.length)) + step)))
    } else if (e.key === 'Escape') setActive(null)
  }

  const a = active != null ? points[active] : null
  // Keep the "avg" tag clear of the latest-value label at the line's end.
  const lastY = lastIdx >= 0 ? y(points[lastIdx].y!) : null
  const avgY = average != null ? y(average) : 0
  const avgLabelY = lastY != null && Math.abs(lastY - avgY) < 16 ? (avgY >= lastY ? lastY + 16 : lastY - 16) : avgY

  return (
    <Card className="!p-0">
      <div className="px-4 pt-4">
        <h3 id={titleId} className="font-semibold text-white">
          {title}
        </h3>
        {note && <p className="mt-0.5 text-xs text-silver-500">{note}</p>}
        <div className="no-print mt-2 flex h-9 items-center rounded-lg bg-ink-850 px-2.5 text-xs" role="status">
          {a ? (
            <span className="min-w-0 truncate">
              <b className="tabular mr-1.5 text-sm text-white">{a.y == null ? 'Not recorded' : format(a.y)}</b>
              <span className="text-silver-300">{a.tip}</span>
            </span>
          ) : (
            <span className="text-silver-500">Tap or drag on the chart to read each round.</span>
          )}
        </div>
      </div>
      <div ref={wrap} className="relative mt-1 select-none">
        {width > 0 && (
          <svg
            width={w}
            height={H}
            role="img"
            aria-labelledby={titleId}
            aria-describedby={`${titleId}-s`}
            tabIndex={0}
            className="block touch-pan-y rounded-lg focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-white/30"
            onPointerDown={pick}
            onPointerMove={pick}
            onPointerLeave={e => e.pointerType === 'mouse' && setActive(null)}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
          >
            <desc id={`${titleId}-s`}>{summary} Use the left and right arrow keys to read each round.</desc>
            {ticks.map(t => (
              <g key={t}>
                <line x1={PAD.left} x2={w - PAD.right} y1={y(t)} y2={y(t)} className="stroke-white/[0.06]" />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tabular fill-silver-500 text-[10px]">
                  {format(t)}
                </text>
              </g>
            ))}
            {points.length > 0 && (
              <>
                <text x={x(0)} y={H - 6} textAnchor={points.length === 1 ? 'middle' : 'start'} className="fill-silver-500 text-[10px]">
                  {points[0].label}
                </text>
                {points.length > 1 && (
                  <text x={x(points.length - 1)} y={H - 6} textAnchor="end" className="fill-silver-500 text-[10px]">
                    {points[points.length - 1].label}
                  </text>
                )}
              </>
            )}
            {average != null && values.length > 1 && (
              <g>
                <line x1={PAD.left} x2={w - PAD.right} y1={y(average)} y2={y(average)} strokeDasharray="4 4" className="stroke-silver-500/60" />
                <text x={w - PAD.right + 6} y={avgLabelY} dy="0.32em" className="fill-silver-500 text-[10px]">
                  avg
                </text>
              </g>
            )}
            {a && active != null && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + ih} className="stroke-silver-400/50" />}
            <path d={d} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-silver-300" />
            {points.map((p, i) =>
              p.y == null ? null : (
                <circle key={p.key} cx={x(i)} cy={y(p.y)} r={i === active ? 6 : 4} strokeWidth={2} className={i === active ? 'fill-white stroke-ink-900' : 'fill-silver-100 stroke-ink-900'} />
              ),
            )}
            {lastIdx >= 0 && (
              <text x={x(lastIdx) + 10} y={y(points[lastIdx].y!)} dy="0.32em" className="tabular fill-white text-[12px] font-semibold">
                {format(points[lastIdx].y!)}
              </text>
            )}
          </svg>
        )}
      </div>
      <details className="border-t border-white/[0.06] px-4 py-2.5 text-sm">
        <summary className="cursor-pointer text-xs font-semibold text-silver-400">Show numbers</summary>
        <table className="tabular mt-2 w-full text-left text-xs">
          <thead className="text-silver-500">
            <tr>
              <th className="py-1 font-medium">Round</th>
              <th className="py-1 text-right font-medium">{column}</th>
            </tr>
          </thead>
          <tbody className="text-silver-200">
            {[...points].reverse().map(p => (
              <tr key={p.key} className="border-t border-white/[0.04]">
                <td className="py-1">{p.tip}</td>
                <td className="py-1 text-right">{p.y == null ? '—' : format(p.y)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  )
}
