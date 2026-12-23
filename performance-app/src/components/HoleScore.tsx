import { useState, type ReactNode } from 'react'
import { Minus, MoreHorizontal, Plus } from 'lucide-react'
import { mutateRound } from '../lib/db'
import { offLowest, playersOf, stableford } from '../lib/games'
import { strokesReceived } from '../lib/handicap'
import type { HoleScore, Partner, Round } from '../lib/types'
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
      className={cx('flex h-13 min-w-0 flex-col items-center justify-center rounded-xl border transition', on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-850 text-silver-100 active:bg-ink-700')}
    >
      <span className="tabular text-xl font-bold leading-none">{label}</span>
      {sub && <span className={cx('mt-1 text-[10px] font-medium leading-none', on ? 'opacity-80' : 'text-silver-400')}>{sub}</span>}
    </button>
  )
}

const head = 'text-xs font-medium uppercase tracking-[0.14em] text-silver-400'

type Update = (patch: (h: HoleScore) => Partial<HoleScore>) => void
/** A number, "picked up", or empty. */
type Entry = number | 'up' | null

/** Strokes each player gets on this hole, by the rules of the game being played. */
export function strokesOn(round: Round, idx: number): number[] {
  const ps = playersOf(round)
  const low = round.game === 'match' || round.game === 'skins'
  return low ? offLowest(round.holes, ps).map(a => a[idx]) : ps.map(p => strokesReceived(round.holes, p.hcp)[idx])
}

/** Everything that is scored on a hole, for the whole flight. Used on the scorecard and over the map. */
export default function HoleScoring({ round, idx }: { round: Round; idx: number }) {
  const hole = round.holes[idx]
  const partners = round.partners ?? []
  const got = strokesOn(round, idx)
  // Each change is worked out from the latest saved hole, so fast taps all count.
  const update: Update = patch => void mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, i) => (i === idx ? { ...h, ...patch(h) } : h)) }))
  const partner = (id: string, v: Entry) =>
    void mutateRound(round.id, r => ({
      ...r,
      partners: r.partners?.map(p => {
        if (p.id !== id) return p
        const picked = (p.picked ?? []).filter(i => i !== idx)
        if (v === 'up') picked.push(idx)
        const next = { ...p, strokes: r.holes.map((_, i) => (i === idx ? (typeof v === 'number' ? v : null) : (p.strokes[i] ?? null))), picked }
        if (!picked.length) delete (next as Partner).picked
        return next
      }),
    }))
  return (
    <div className="space-y-3">
      <ScoreEntry hole={hole} label={partners.length ? 'You' : 'Score'} onChange={update} note={round.game === 'stableford' && (hole.strokes != null || hole.picked) ? `${hole.strokes == null ? 0 : stableford(hole.strokes, hole.par, got[0])} pts` : undefined} />
      {partners.length > 0 && (
        <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {partners.map((p, k) => (
            <PartnerRow key={`${p.id}-${idx}`} p={p} index={idx} par={hole.par} received={got[k + 1]} onScore={v => partner(p.id, v)} />
          ))}
        </ul>
      )}
    </div>
  )
}

const small = 'grid h-9 place-items-center rounded-lg bg-ink-800 text-silver-100 active:bg-ink-700 disabled:opacity-30'

/** Score and putts in one tap each; − and + reach anything outside the buttons. A set score is only removed by Clear. */
function ScoreEntry({ hole, label, note, onChange }: { hole: HoleScore; label: string; note?: string; onChange: Update }) {
  const first = Math.max(1, hole.par - 1)
  const scores = [0, 1, 2, 3, 4].map(i => first + i)
  const put = (h: HoleScore, strokes: number): Partial<HoleScore> => ({ strokes, picked: undefined, putts: h.putts != null && h.putts > strokes ? strokes : h.putts })
  const step = (d: 1 | -1) => onChange(h => put(h, h.strokes == null ? (d === 1 ? h.par : Math.max(1, h.par - 1)) : clamp(h.strokes + d, 1, 15)))
  const v = hole.strokes
  const up = v == null && !!hole.picked
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Your score">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className={cx(head, 'min-w-0 truncate')}>
            {label}
            {(v != null || up) && <b className="ml-2 normal-case tracking-normal text-white">{v != null ? `${v} · ${scoreName(v, hole.par)}` : 'Picked up'}{note ? ` · ${note}` : ''}</b>}
          </span>
          <span className="flex shrink-0 gap-1.5">
            {v != null || up ? (
              <button type="button" aria-label="Clear your score" onClick={() => onChange(() => ({ strokes: null, picked: undefined, putts: null }))} className={cx(small, 'px-2.5 text-xs font-semibold')}>Clear</button>
            ) : (
              <button type="button" onClick={() => onChange(() => ({ strokes: null, picked: true, putts: null }))} className={cx(small, 'px-2.5 text-xs font-semibold')}>Pick up</button>
            )}
            <button type="button" aria-label="Score minus one" disabled={v != null && v <= 1} onClick={() => step(-1)} className={cx(small, 'w-10')}><Minus className="size-4" /></button>
            <button type="button" aria-label="Score plus one" disabled={v != null && v >= 15} onClick={() => step(1)} className={cx(small, 'w-10')}><Plus className="size-4" /></button>
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {scores.map(n => <Chip key={n} on={v === n} label={n} sub={scoreName(n, hole.par)} aria={`Score ${n}, ${scoreName(n, hole.par)}`} onClick={() => onChange(h => put(h, n))} />)}
        </div>
      </div>
      <div role="group" aria-label="Putts" className="flex items-center gap-1.5">
        <span className="w-11 shrink-0 text-xs font-medium text-silver-400">Putts</span>
        <div className="grid flex-1 grid-cols-5 gap-1.5">
          {[0, 1, 2, 3, 4].map(n => {
            const on = n === 4 ? (hole.putts ?? 0) >= 4 : hole.putts === n
            // Tapping 4+ again counts up to 6. A second tap on 0 to 3 takes the putts off again.
            const next = n < 4 ? (on ? null : n) : !on ? 4 : Math.min(6, hole.strokes ?? 6, hole.putts! + 1)
            const blocked = up || (hole.strokes != null && n > hole.strokes)
            return (
              <button key={n} type="button" disabled={blocked} aria-pressed={on} aria-label={`${n === 4 ? '4 or more' : n} putt${n === 1 ? '' : 's'}`} onClick={() => onChange(() => ({ putts: next }))} className={cx('tabular h-11 rounded-xl border text-lg font-bold transition disabled:opacity-25', on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-850 text-silver-100 active:bg-ink-700')}>
                {n === 4 ? (on ? hole.putts : '4+') : n}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** One line per playing partner: par, bogey and double in one tap, everything else behind the last button. */
function PartnerRow({ p, index, par, received, onScore }: { p: Partner; index: number; par: number; received: number; onScore: (v: Entry) => void }) {
  const [open, setOpen] = useState(false)
  const s = p.strokes[index] ?? null
  const up = s == null && !!p.picked?.includes(index)
  const quick = [par, par + 1, par + 2]
  const other = up || (s != null && !quick.includes(s))
  const pick = (v: Entry) => {
    onScore(v)
    setOpen(false)
  }
  const btn = (on: boolean) => cx('tabular grid h-11 place-items-center rounded-xl border text-lg font-bold', on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-850 text-silver-100 active:bg-ink-700')
  const from = Math.max(1, par - 2)
  return (
    <li className="py-1.5 last:pb-0" role="group" aria-label={`${p.name}'s score`}>
      <div className="flex items-center gap-1.5">
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-semibold text-white">{p.name}</span>
          {received !== 0 && <span className="block truncate text-xs text-silver-400">{received > 0 ? `gets ${received}` : `gives ${-received}`}</span>}
        </span>
        {quick.map(n => <button key={n} type="button" aria-pressed={s === n} aria-label={`${p.name} ${n}, ${scoreName(n, par)}`} onClick={() => pick(n)} className={cx(btn(s === n), 'w-[46px]')}>{n}</button>)}
        <button type="button" aria-expanded={open} aria-label={`${p.name}: ${up ? 'picked up' : other ? s : 'other scores'}`} onClick={() => setOpen(o => !o)} className={cx(btn(other), 'w-[46px]')}>
          {up ? <span className="text-sm">PU</span> : other ? s : <MoreHorizontal className="size-5" aria-hidden />}
        </button>
      </div>
      {open && (
        <div className="mt-1.5 grid grid-cols-5 gap-1.5 rounded-xl bg-ink-800 p-1.5">
          {Array.from({ length: 10 }, (_, i) => from + i).map(n => <button key={n} type="button" aria-label={`${p.name} ${n} strokes`} aria-pressed={s === n} onClick={() => pick(n)} className={btn(s === n)}>{n}</button>)}
          <button type="button" aria-pressed={up} onClick={() => pick('up')} className={cx(btn(up), 'col-span-3 !text-sm')}>Picked up</button>
          <button type="button" disabled={s == null && !up} aria-label={`Clear ${p.name}'s score`} onClick={() => pick(null)} className={cx(btn(false), 'col-span-2 !text-sm disabled:opacity-30')}>Clear</button>
        </div>
      )}
    </li>
  )
}
