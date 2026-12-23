import type { ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { HoleScore, Partner } from '../lib/types'
import { cx } from './ui'

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** "Birdie", "Bogey"… for a score on a par. */
export function scoreName(strokes: number, par: number) {
  if (strokes === 1) return 'Hole in one'
  const d = strokes - par
  if (d <= -3) return 'Albatross'
  return { '-2': 'Eagle', '-1': 'Birdie', '0': 'Par', '1': 'Bogey', '2': 'Double', '3': 'Triple' }[String(d)] ?? `+${d}`
}

export function Chip({ on, label, sub, onClick, aria }: { on: boolean; label: ReactNode; sub?: string; onClick: () => void; aria?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={aria}
      onClick={onClick}
      className={cx('flex h-14 min-w-0 flex-col items-center justify-center rounded-xl border transition', on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-850 text-silver-100 active:bg-ink-700')}
    >
      <span className="tabular text-xl font-bold leading-none">{label}</span>
      {sub && <span className={cx('mt-1 text-[10px] font-medium leading-none', on ? 'opacity-80' : 'text-silver-400')}>{sub}</span>}
    </button>
  )
}

const head = 'text-xs font-medium uppercase tracking-[0.14em] text-silver-400'

type Update = (patch: (h: HoleScore) => Partial<HoleScore>) => void

/** Score and putts in one tap each; − and + reach anything outside the buttons. */
export default function ScoreEntry({ hole, onChange }: { hole: HoleScore; onChange: Update }) {
  const first = Math.max(1, hole.par - 1)
  const scores = [0, 1, 2, 3, 4].map(i => first + i)
  const set = (strokes: number | null) => onChange(h => ({ strokes, putts: h.putts != null && strokes != null && h.putts > strokes ? strokes : h.putts }))
  const step = (d: 1 | -1) => onChange(h => {
    const strokes = h.strokes == null ? (d === 1 ? h.par : Math.max(1, h.par - 1)) : clamp(h.strokes + d, 1, 15)
    return { strokes, putts: h.putts != null && h.putts > strokes ? strokes : h.putts }
  })
  const v = hole.strokes
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Score">
        <div className="mb-2 flex items-center justify-between">
          <span className={head}>Score{v != null && <b className="ml-2 normal-case tracking-normal text-white">{v} · {scoreName(v, hole.par)}</b>}</span>
          <span className="flex gap-1.5">
            <button type="button" aria-label="Score minus one" disabled={v != null && v <= 1} onClick={() => step(-1)} className="grid h-9 w-11 place-items-center rounded-lg bg-ink-800 text-silver-100 active:bg-ink-700 disabled:opacity-30"><Minus className="size-4" /></button>
            <button type="button" aria-label="Score plus one" disabled={v != null && v >= 15} onClick={() => step(1)} className="grid h-9 w-11 place-items-center rounded-lg bg-ink-800 text-silver-100 active:bg-ink-700 disabled:opacity-30"><Plus className="size-4" /></button>
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {scores.map(n => <Chip key={n} on={v === n} label={n} sub={scoreName(n, hole.par)} aria={`Score ${n}, ${scoreName(n, hole.par)}`} onClick={() => set(v === n ? null : n)} />)}
        </div>
      </div>
      <div role="group" aria-label="Putts">
        <div className={cx(head, 'mb-2')}>Putts</div>
        <div className="grid grid-cols-5 gap-1.5">
          {[0, 1, 2, 3, 4].map(n => {
            const on = n === 4 ? (hole.putts ?? 0) >= 4 : hole.putts === n
            const label = n === 4 ? (on ? String(hole.putts) : '4+') : n
            // Tapping 4+ again counts up: 5, 6, then clear.
            const next = n < 4 ? (on ? null : n) : !on ? 4 : hole.putts! < Math.min(6, hole.strokes ?? 6) ? hole.putts! + 1 : null
            const blocked = hole.strokes != null && n > hole.strokes
            return (
              <button key={n} type="button" disabled={blocked} aria-pressed={on} aria-label={`${n === 4 ? '4 or more' : n} putt${n === 1 ? '' : 's'}`} onClick={() => onChange(() => ({ putts: next }))} className={cx('tabular h-12 rounded-xl border text-lg font-bold transition disabled:opacity-25', on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-850 text-silver-100 active:bg-ink-700')}>
                {label}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** One line per playing partner: a tap on the number gives them par, − and + do the rest. */
export function PartnerScores({ partners, index, par, received, onScore }: { partners: Partner[]; index: number; par: number; received: number[]; onScore: (id: string, fn: (s: number | null) => number | null) => void }) {
  return (
    <ul className="divide-y divide-white/[0.06]">
      {partners.map((p, k) => {
        const s = p.strokes[index] ?? null
        const dots = received[k]
        return (
          <li key={p.id} className="flex items-center gap-2 py-2 first:pt-0 last:pb-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-white">{p.name}</span>
              <span className="block text-xs text-silver-400">
                {p.hcp == null ? 'No handicap' : `Handicap ${p.hcp < 0 ? '+' + -p.hcp : p.hcp}`}
                {dots > 0 && ` · gets ${dots} here`}
              </span>
            </span>
            <button type="button" aria-label={`${p.name} minus one`} disabled={s === 1} onClick={() => onScore(p.id, c => (c == null ? Math.max(1, par - 1) : clamp(c - 1, 1, 15)))} className="grid size-11 place-items-center rounded-xl bg-ink-800 text-silver-100 active:bg-ink-700 disabled:opacity-30"><Minus className="size-4" /></button>
            <button type="button" aria-label={`${p.name}: ${s ?? 'no score, tap for par'}`} onClick={() => onScore(p.id, c => (c == null ? par : null))} className={cx('tabular h-11 w-12 rounded-xl text-2xl font-bold', s == null ? 'text-silver-500' : 'text-white')}>{s ?? '–'}</button>
            <button type="button" aria-label={`${p.name} plus one`} disabled={s === 15} onClick={() => onScore(p.id, c => (c == null ? par + 1 : clamp(c + 1, 1, 15)))} className="grid size-11 place-items-center rounded-xl bg-ink-800 text-silver-100 active:bg-ink-700 disabled:opacity-30"><Plus className="size-4" /></button>
          </li>
        )
      })}
    </ul>
  )
}
