import { holeGir } from '../lib/stats'
import type { HoleScore } from '../lib/types'
import { cx } from './ui'

function scoreCls(h: HoleScore) {
  if (h.strokes == null) return 'text-silver-500'
  const d = h.strokes - h.par
  if (d <= -1) return 'rounded-full ring-1 ring-silver-200 text-white'
  if (d === 1) return 'rounded-sm ring-1 ring-silver-500 text-silver-100'
  if (d >= 2) return 'rounded-sm ring-2 ring-silver-500 text-silver-100'
  return 'text-white'
}

export function NineTable({ holes, label }: { holes: HoleScore[]; label: string }) {
  const sum = (f: (h: HoleScore) => number | null) => {
    const v = holes.map(f).filter((x): x is number => x != null)
    return v.length ? v.reduce((a, b) => a + b, 0) : '–'
  }
  const fw = (h: HoleScore) => (h.par === 3 || h.fairway === 'na' ? '' : h.fairway === 'hit' ? '●' : h.fairway ? { left: '←', right: '→', short: '↓' }[h.fairway] : '')
  return (
    <div className="-mx-2 overflow-x-auto">
      <table className="tabular w-full min-w-[300px] table-fixed border-separate border-spacing-0 text-center text-[13px] sm:text-sm">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="text-[11px] uppercase tracking-wider text-silver-400">
            <th scope="row" className="w-11 py-2 text-left text-[10px] font-semibold tracking-normal sm:w-16 sm:text-[11px]">Hole</th>
            {holes.map(h => <th key={h.number} scope="col" className="font-semibold">{h.number}</th>)}
            <th scope="col" className="font-semibold">{label}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="text-silver-400">
            <th scope="row" className="py-2 text-left text-[10px] font-semibold uppercase sm:text-[11px]">Par</th>
            {holes.map(h => <td key={h.number}>{h.par}</td>)}
            <td className="font-semibold">{sum(h => h.par)}</td>
          </tr>
          <tr>
            <th scope="row" className="py-2 text-left text-[10px] font-semibold uppercase sm:text-[11px] text-silver-400">Score</th>
            {holes.map(h => (
              <td key={h.number}>
                <span className={cx('inline-grid size-[25px] sm:size-7 place-items-center font-semibold', scoreCls(h))}>{h.strokes ?? (h.picked ? <abbr title="Picked up" className="text-[11px] no-underline">PU</abbr> : '–')}</span>
              </td>
            ))}
            <td className="font-bold text-white">{sum(h => h.strokes)}</td>
          </tr>
          <tr className="text-silver-300">
            <th scope="row" className="py-2 text-left text-[10px] font-semibold uppercase sm:text-[11px] text-silver-400">Putts</th>
            {holes.map(h => <td key={h.number}>{h.putts ?? '–'}</td>)}
            <td className="font-semibold">{sum(h => h.putts)}</td>
          </tr>
          <tr className="text-silver-300">
            <th scope="row" className="py-2 text-left text-[10px] font-semibold uppercase sm:text-[11px] text-silver-400">FW</th>
            {holes.map(h => <td key={h.number} aria-label={h.fairway ?? 'not recorded'}>{fw(h)}</td>)}
            <td />
          </tr>
          <tr className="text-silver-300">
            <th scope="row" className="py-2 text-left text-[10px] font-semibold uppercase sm:text-[11px] text-silver-400">GIR</th>
            {holes.map(h => {
              const g = holeGir(h)
              return <td key={h.number} aria-label={g == null ? 'not recorded' : g ? 'yes' : 'no'}>{g == null ? '' : g ? '●' : '○'}</td>
            })}
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  )
}
