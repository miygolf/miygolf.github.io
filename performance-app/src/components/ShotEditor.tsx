import { useState } from 'react'
import { MapPin, Trash2 } from 'lucide-react'
import { fromGreenUnit, greenUnit, toGreenUnit } from '../lib/sg'
import { STRIKES } from '../lib/shots'
import { fromMetres, toMetres, unitShort } from '../lib/units'
import type { ClubStat } from '../lib/clubs'
import type { Club, Lie, TrackedShot, Units } from '../lib/types'
import Sheet from './Sheet'
import { ClubRow, LiePicker, PuttChips, likelyClubs } from './ShotFields'
import { Button, cx, inputCls } from './ui'

const head = 'mb-1.5 text-xs font-medium uppercase tracking-[0.14em] text-silver-400'
const chip = (on: boolean) => cx('h-11 rounded-xl border px-2 text-sm font-semibold', on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-800 text-silver-100 active:bg-ink-700')

/** Everything about one shot, on one sheet. Nothing changes until Save. */
export default function ShotEditor({ shot, index, units, bag, stats, onSave, onDelete, onInsert, onSend, holes, onClose }: { shot: TrackedShot; index: number; units: Units; bag: Club[]; stats?: Map<string, ClubStat>; onSave: (s: TrackedShot) => void; onDelete: () => void; onInsert: () => void; /** Moves this shot and the ones after it to another hole. */ onSend?: (idx: number) => void; /** The holes it can go to. */ holes?: { idx: number; number: number }[]; onClose: () => void }) {
  const show = (m: number | null, l: Lie) => (m == null ? '' : l === 'G' ? toGreenUnit(m, units).toFixed(units === 'yards' ? 0 : 1).replace(/\.0$/, '') : String(Math.round(fromMetres(m, units))))
  const [lie, setLie] = useState<Lie>(shot.lie)
  const [text, setText] = useState(show(shot.dist, shot.lie))
  const [club, setClub] = useState(shot.club ?? null)
  const [pen, setPen] = useState(shot.pen ?? 0)
  const [strike, setStrike] = useState(shot.strike ?? null)
  const [err, setErr] = useState<string | null>(null)
  const [to, setTo] = useState('')
  const green = lie === 'G'
  const unit = green ? greenUnit(units) : unitShort(units)
  const max = green ? (units === 'yards' ? 200 : 60) : units === 'yards' ? 700 : 640
  const typed = text !== show(shot.dist, shot.lie) || lie !== shot.lie

  const save = () => {
    const v = Number(text.replace(',', '.'))
    if (text.trim() && (!Number.isFinite(v) || v <= 0 || v > max)) return setErr(`Enter a distance up to ${max} ${unit}.`)
    const next: TrackedShot = { ...shot, lie, club }
    delete next.guess
    delete next.todo
    if (typed) {
      next.dist = text.trim() ? Math.round((green ? fromGreenUnit(v, units) : toMetres(v, units)) * 10) / 10 : null
      delete next.auto
      delete next.kept
    }
    if (pen) next.pen = pen
    else delete next.pen
    if (strike) next.strike = strike
    else delete next.strike
    if (!club) delete next.club
    onSave(next)
  }

  return (
    <Sheet title={`Shot ${index + 1}`} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <div className={head}>Played from</div>
          <LiePicker value={lie} label="Played from" onChange={l => { if ((l === 'G') !== green) setText(''); if (l === 'G' && !club) setClub('PT'); if (l !== 'G' && club === 'PT') setClub(null); setLie(l); setErr(null) }} />
          {shot.guess && lie === shot.lie && <p className="mt-1.5 text-xs text-warn">The map can’t tell what this lie was. Check it, then save.</p>}
        </div>
        <div>
          <label className={cx(head, 'block')} htmlFor="shot-dist">Distance to the hole ({unit})</label>
          <input id="shot-dist" className={cx(inputCls, 'tabular font-semibold')} inputMode="decimal" value={text} placeholder="Not known yet" aria-invalid={!!err} onChange={e => { setText(e.target.value.replace(/[^\d.,]/g, '').slice(0, 5)); setErr(null) }} />
          {green && <div className="mt-2"><PuttChips units={units} value={text ? Number(text) : null} onPick={n => (setText(String(n)), setErr(null))} /></div>}
          {err ? <p role="alert" className="mt-1.5 text-xs text-bad">{err}</p> : shot.auto && !typed ? <p className="mt-1.5 flex items-center gap-1 text-xs text-silver-400"><MapPin className="size-3.5" aria-hidden /> Measured on the map. A number you type replaces it.</p> : null}
        </div>
        <div className="px-3 -mx-3 overflow-hidden">
          <div className={head}>Club</div>
          <ClubRow label="Club" clubs={green ? [...bag.filter(c => c.inBag && c.type === 'putter'), ...bag.filter(c => c.inBag && c.type !== 'putter')] : likelyClubs(bag, stats, shot.dist, lie === 'T')} value={club} onPick={id => setClub(id === club ? null : id)} />
        </div>
        <div>
          <div className={head}>Penalty after this shot</div>
          <div role="radiogroup" aria-label="Penalty after this shot" className="grid grid-cols-3 gap-1.5">
            {[0, 1, 2].map(n => <button key={n} type="button" role="radio" aria-checked={pen === n} onClick={() => setPen(n)} className={chip(pen === n)}>{n ? `+${n}` : 'None'}</button>)}
          </div>
        </div>
        <div>
          <div className={head}>How was the strike? (optional)</div>
          <div role="group" aria-label="Strike" className="grid grid-cols-3 gap-1.5">
            {STRIKES.map(s => <button key={s.id} type="button" aria-pressed={strike === s.id} onClick={() => setStrike(strike === s.id ? null : s.id)} className={chip(strike === s.id)}>{s.name}</button>)}
          </div>
        </div>
        <Button variant="primary" className="w-full" onClick={save}>Save shot</Button>
        <div className="grid grid-cols-2 gap-2">
          <Button className="!px-2 text-sm" onClick={onInsert}>Add a shot before</Button>
          <Button variant="danger" className="!px-2 text-sm" onClick={onDelete}><Trash2 className="size-4" aria-hidden /> Delete shot</Button>
        </div>
        {onSend && !!holes?.length && (
          <div className="border-t border-white/[0.06] pt-3">
            <label className={cx(head, 'block')} htmlFor="shot-hole">Played on another hole?</label>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <select id="shot-hole" className={cx(inputCls, '!h-12')} value={to} onChange={e => setTo(e.target.value)}>
                <option value="">Choose the hole</option>
                {holes.map(h => <option key={h.idx} value={h.idx}>Hole {h.number}</option>)}
              </select>
              <Button className="!h-12" disabled={!to} onClick={() => onSend(Number(to))}>Move</Button>
            </div>
            <p className="mt-1.5 text-xs text-silver-400">Moves shot {index + 1} and every shot after it.</p>
          </div>
        )}
      </div>
    </Sheet>
  )
}
