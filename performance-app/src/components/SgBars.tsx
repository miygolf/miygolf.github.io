import { BENCHES, fmtSg, SG_CATS, type Bench, type SgSplit } from '../lib/sg'
import { cx, Segmented } from './ui'
import { useSgBench } from '../hooks/useSgBench'

/**
 * Strokes gained by category as bars either side of a centre line (0 = a typical 8–16 handicap golfer).
 * Gained goes right, lost goes left; the signed number and the words carry the meaning, not just the colour.
 */
export default function SgBars({ split, label, total = true }: { split: SgSplit; label: string; total?: boolean }) {
  const rows: { name: string; v: number; total?: boolean }[] = SG_CATS.map(c => ({ name: c.name, v: split[c.id] }))
  if (total) rows.push({ name: 'Total', v: split.total, total: true })
  const max = Math.max(0.5, ...rows.map(r => Math.abs(r.v)))
  return (
    <ul className="space-y-2" aria-label={label}>
      {rows.map(r => {
        const w = (Math.abs(r.v) / max) * 50
        const zero = Math.abs(r.v) < 0.05
        return (
          <li
            key={r.name}
            className={cx('grid grid-cols-[7.5rem_1fr_3.25rem] items-center gap-3 text-sm', r.total && 'border-t border-white/[0.06] pt-2 font-semibold')}
            title={`${r.name}: ${fmtSg(r.v)} ${r.v >= 0 ? 'gained' : 'lost'}`}
          >
            <span className={cx('truncate', r.total ? 'text-white' : 'text-silver-300')}>{r.name}</span>
            <span className="sg-track relative h-2.5 rounded bg-white/[0.04]">
              <span className="sg-mid absolute inset-y-[-3px] left-1/2 w-px bg-white/25" aria-hidden />
              {!zero && (
                <span
                  className={cx('absolute inset-y-0 block', r.v > 0 ? 'sg-pos rounded-r bg-good' : 'sg-neg rounded-l bg-bad')}
                  style={r.v > 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
                />
              )}
            </span>
            <span className="tabular text-right text-white">{fmtSg(r.v)}</span>
          </li>
        )
      })}
    </ul>
  )
}

export function SgScale() {
  return (
    <div className="mt-2 grid grid-cols-[7.5rem_1fr_3.25rem] gap-3 text-[11px] text-silver-500" aria-hidden>
      <span />
      <span className="relative flex justify-between whitespace-nowrap">
        <span>← lost</span>
        <span className="absolute left-1/2 -translate-x-1/2">0</span>
        <span>gained →</span>
      </span>
      <span />
    </div>
  )
}

/** "Compare with: 8–16 handicap | PGA Tour". The choice is remembered and applies on every screen. */
export function SgBenchSwitch({ className }: { className?: string }) {
  const [bench, setBench] = useSgBench()
  return (
    <div className={cx('no-print', className)}>
      <div className="mb-1.5 text-xs font-medium uppercase tracking-[0.12em] text-silver-400">Compare with</div>
      <Segmented<Bench> label="Compare with" value={bench} onChange={setBench} options={BENCHES} />
    </div>
  )
}
