import { Minus, Plus } from 'lucide-react'
import { LIES } from '../lib/sg'
import { median } from '../lib/shotlab'
import { clubDistance, clubShort, type ClubStat } from '../lib/clubs'
import { fromMetres } from '../lib/units'
import type { Club, Lie, Units } from '../lib/types'
import { cx, inputCls } from './ui'

/** Putt lengths that cover almost every first and second putt, in feet or metres. */
export const PUTTS: Record<Units, number[]> = { yards: [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50], metres: [0.3, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15] }

const pick = (on: boolean) => (on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-800 text-silver-100 active:bg-ink-700')

export function LiePicker({ value, onChange, label, tee = true }: { value: Lie | null; onChange: (l: Lie) => void; label: string; tee?: boolean }) {
  const list = tee ? LIES : LIES.filter(l => l.id !== 'T')
  return (
    <div role="radiogroup" aria-label={label} className={cx('grid gap-1.5', tee ? 'grid-cols-3' : 'grid-cols-5')}>
      {list.map(l => (
        <button key={l.id} type="button" role="radio" aria-checked={value === l.id} aria-label={l.name} onClick={() => onChange(l.id)} className={cx('h-11 rounded-xl border px-0.5 text-[13px] font-semibold', pick(value === l.id))}>
          {tee ? l.short : l.short.replace('Trouble', 'Trees')}
        </button>
      ))}
    </div>
  )
}

/** Clubs in one row that scrolls sideways, the likeliest for the distance first. */
export function ClubRow({ clubs, value, onPick, label, none }: { clubs: Club[]; value?: string | null; onPick: (id: string | null) => void; label: string; none?: string }) {
  return (
    <div role="group" aria-label={label} className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1">
      {clubs.map(c => (
        <button key={c.id} type="button" aria-pressed={value === c.id} aria-label={c.name} onClick={() => onPick(c.id)} className={cx('h-12 min-w-[3.25rem] shrink-0 rounded-xl border px-3 text-[15px] font-bold', pick(value === c.id))}>
          {clubShort(c)}
        </button>
      ))}
      {none && (
        <button type="button" onClick={() => onPick(null)} className="h-12 shrink-0 rounded-xl border border-dashed border-white/20 px-3 text-sm font-medium text-silver-300">
          {none}
        </button>
      )}
    </div>
  )
}

/** How far clubs usually go (metres). Only for the order of the buttons, never shown: the player's own distances come first. */
const GUIDE: Record<string, number> = { D: 200, '3W': 184, '4W': 178, '5W': 172, '7W': 162, '9W': 152, '2H': 175, '3H': 168, '4H': 160, '5H': 152, '6H': 144, '2i': 172, '3i': 165, '4i': 158, '5i': 150, '6i': 141, '7i': 132, '8i': 122, '9i': 112, PW: 100, AW: 88, GW: 86, SW: 72, LW: 58 }
const BY_TYPE = { driver: 200, wood: 172, hybrid: 160, iron: 132, wedge: 80, putter: 0 }

/** Clubs for this shot, the likeliest for the distance first. */
export function likelyClubs(bag: Club[], stats: Map<string, ClubStat> | undefined, metres: number | null, tee: boolean) {
  const inBag = bag.filter(c => c.inBag && !(tee && c.type === 'putter'))
  if (metres == null) return inBag
  const guide = (c: Club) => GUIDE[c.id] ?? BY_TYPE[c.type]
  const own = (c: Club) => (stats ? clubDistance(c, stats) : c.distance)
  // A longer or shorter hitter than the guide: stretch it to their known clubs.
  const k = median(inBag.filter(c => c.type !== 'putter' && own(c) != null).map(c => own(c)! / guide(c))) ?? 1
  const off = (c: Club) => (c.type === 'putter' ? 900 : c.type === 'driver' && !tee ? 800 : 0) + Math.abs((own(c) ?? guide(c) * k) - metres)
  return inBag.slice().sort((x, y) => off(x) - off(y))
}

/**
 * Distance to the hole: drag for a rough number, − and + to set it exactly, or type it.
 * `text` is empty until the player has said something, so nothing is ever assumed.
 */
export function DistanceInput({ text, onText, max, unit, label, invalid, hint }: { text: string; onText: (t: string) => void; max: number; unit: string; label: string; invalid?: boolean; hint?: string }) {
  const v = Number(text.replace(',', '.'))
  const set = text.trim() !== '' && Number.isFinite(v)
  const step = (d: number) => onText(String(Math.max(1, Math.round((set ? v : Math.round(max / 2)) + d))))
  const small = 'grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-800 text-silver-100 active:bg-ink-700'
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label="One less" onClick={() => step(-1)} className={small}><Minus className="size-4" /></button>
        <span className="relative min-w-0 flex-1">
          <input className={cx(inputCls, 'px-9 text-center !text-xl font-bold tabular')} inputMode="decimal" aria-label={label} aria-invalid={invalid} value={text} placeholder="–" onChange={e => onText(e.target.value.replace(/[^\d.,]/g, '').slice(0, 5))} />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-silver-400">{unit}</span>
        </span>
        <button type="button" aria-label="One more" onClick={() => step(1)} className={small}><Plus className="size-4" /></button>
      </div>
      <input type="range" className="shot-range mt-2 w-full" min={1} max={Math.max(10, Math.round(max))} step={1} value={set ? Math.min(max, Math.max(1, v)) : Math.round(max / 2)} data-empty={!set || undefined} aria-label={`${label}, slider`} onChange={e => onText(e.target.value)} />
      {hint && <p className={cx('mt-1 text-xs', invalid ? 'text-bad' : 'text-silver-400')} role={invalid ? 'alert' : undefined}>{hint}</p>}
    </div>
  )
}

/** One tap per putt length. */
export function PuttChips({ units, onPick, value, row }: { units: Units; onPick: (v: number) => void; value?: number | null; /** One line that scrolls sideways. */ row?: boolean }) {
  return (
    <div role="group" aria-label={`Putt length in ${units === 'yards' ? 'feet' : 'metres'}`} className={row ? '-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1' : 'grid grid-cols-5 gap-1.5'}>
      {PUTTS[units].map(n => (
        <button key={n} type="button" aria-label={`${n} ${units === 'yards' ? 'feet' : 'metres'}`} aria-pressed={value === n} onClick={() => onPick(n)} className={cx('tabular rounded-xl border text-[15px] font-bold', row ? 'h-12 min-w-12 shrink-0 px-2' : 'h-11', pick(value === n))}>
          {n}
        </button>
      ))}
    </div>
  )
}

export const asText = (m: number, units: Units) => String(Math.round(fromMetres(m, units)))
