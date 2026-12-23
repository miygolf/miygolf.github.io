import { useMemo, useState } from 'react'
import { Plus, UserPlus, X } from 'lucide-react'
import { mutateCourse, uid } from '../lib/db'
import { GAMES } from '../lib/games'
import { courseHandicap, handicapFrom } from '../lib/handicap'
import { formatHandicap } from '../lib/stats'
import type { Course, CourseTee, GameId, Partner, Round } from '../lib/types'
import { useProfile, useRounds } from '../hooks/useData'
import { Button, Field, Notice, Segmented, cx, inputCls } from './ui'

/** The index used for course handicaps: the player's own from Profile, else the one worked out from their rounds. */
export function useIndex() {
  const p = useProfile()
  const rounds = useRounds()
  const worked = useMemo(() => (rounds ? handicapFrom(rounds) : null), [rounds])
  if (p.handicap != null) return { index: p.handicap, from: 'your profile', worked }
  if (worked?.index != null && !worked.sample) return { index: worked.index, from: 'your rounds here', worked }
  return { index: null, from: '', worked }
}

export const parseHcp = (t: string): number | null | undefined => {
  const s = t.trim().replace(',', '.')
  if (!s) return null
  const n = Number(s.replace(/^\+/, '-'))
  return Number.isFinite(n) && n >= -10 && n <= 72 ? Math.round(n) : undefined
}
export const showHcp = (n: number | null | undefined) => (n == null ? '' : n < 0 ? `+${-n}` : String(n))

/** Rating 55–85 and slope 55–155 are the limits printed on real scorecards (18 holes). */
function checkTee(name: string, rating: string, slope: string): { tee?: Omit<CourseTee, 'id'>; error?: string } {
  const r = Number(rating.replace(',', '.'))
  const s = Number(slope)
  if (!name.trim()) return { error: 'Give the tee a name, e.g. White.' }
  if (!(r >= 50 && r <= 85)) return { error: 'Course rating is a number like 71.3 (for 18 holes).' }
  if (!(Number.isInteger(s) && s >= 55 && s <= 155)) return { error: 'Slope is a whole number from 55 to 155.' }
  return { tee: { name: name.trim().slice(0, 24), rating: Math.round(r * 10) / 10, slope: s } }
}

export function TeeForm({ course, onSaved, onCancel }: { course?: Course; onSaved: (t: Omit<CourseTee, 'id'>) => void; onCancel?: () => void }) {
  const [name, setName] = useState('')
  const [rating, setRating] = useState('')
  const [slope, setSlope] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const save = async () => {
    const { tee, error } = checkTee(name, rating, slope)
    if (!tee) return setErr(error!)
    if (course) await mutateCourse(course.id, c => ({ ...c, tees: [...(c.tees ?? []), { id: uid(), ...tee }] }))
    onSaved(tee)
  }
  return (
    <div className="space-y-3 rounded-xl bg-ink-800 p-3">
      <p className="text-xs text-silver-400">Copy these from the club's scorecard. They make your handicap index right for this course.</p>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Tee"><input className={cx(inputCls, '!px-2.5')} value={name} onChange={e => setName(e.target.value)} placeholder="White" maxLength={24} /></Field>
        <Field label="Rating"><input className={cx(inputCls, '!px-2.5')} value={rating} onChange={e => setRating(e.target.value)} inputMode="decimal" placeholder="71.3" /></Field>
        <Field label="Slope"><input className={cx(inputCls, '!px-2.5')} value={slope} onChange={e => setSlope(e.target.value)} inputMode="numeric" placeholder="128" /></Field>
      </div>
      {err && <Notice tone="error">{err}</Notice>}
      <div className="flex gap-2">
        {onCancel && <Button className="flex-1" onClick={onCancel}>Cancel</Button>}
        <Button className="flex-1" onClick={save}>Save tee</Button>
      </div>
    </div>
  )
}

/** Tee choice: the course's saved tees, "not set", or a new one typed from the scorecard. */
export function TeePicker({ course, value, onChange }: { course?: Course; value: Round['tee']; onChange: (t: Round['tee']) => void }) {
  const [adding, setAdding] = useState(false)
  const same = (a: { name: string; rating: number; slope: number }, b: Round['tee']) => !!b && a.name === b.name && a.rating === b.rating && a.slope === b.slope
  const tees: { name: string; rating: number; slope: number }[] = [...(course?.tees ?? [])]
  if (value && !tees.some(t => same(t, value))) tees.push(value)
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tee">
        {tees.map((t, i) => (
          <button key={i} type="button" aria-pressed={same(t, value)} onClick={() => onChange(same(t, value) ? undefined : { name: t.name, rating: t.rating, slope: t.slope })} className={cx('h-12 rounded-xl border px-3.5 text-left text-sm font-semibold leading-tight', same(t, value) ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-850 text-silver-100')}>
            {t.name}
            <span className="tabular block text-[11px] font-medium opacity-70">{t.rating.toFixed(1)} / {t.slope}</span>
          </button>
        ))}
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex h-12 items-center gap-1.5 rounded-xl border border-dashed border-white/20 px-3.5 text-sm font-medium text-silver-300">
            <Plus className="size-4" aria-hidden /> {tees.length ? 'Another tee' : 'Add rating & slope'}
          </button>
        )}
      </div>
      {adding && <TeeForm course={course} onCancel={() => setAdding(false)} onSaved={t => (setAdding(false), onChange(t))} />}
    </div>
  )
}

export function GamePicker({ value, onChange, players }: { value: GameId; onChange: (g: GameId) => void; players: number }) {
  return (
    <div>
      <Segmented<GameId> label="Game" value={value} onChange={onChange} options={GAMES.map(g => ({ value: g.value, label: g.label }))} />
      <p className="mt-1.5 text-xs text-silver-500">
        {GAMES.find(g => g.value === value)!.note}
        {(value === 'match' || value === 'skins') && players < 2 && ' Add a player below.'}
      </p>
    </div>
  )
}

export interface PartnerDraft {
  id: string
  name: string
  hcp: string
}
export const draftOf = (p: Partner): PartnerDraft => ({ id: p.id, name: p.name, hcp: showHcp(p.hcp) })

/** Up to three others in the flight. Names used before are offered while typing. */
export function PartnerEditor({ value, onChange }: { value: PartnerDraft[]; onChange: (p: PartnerDraft[]) => void }) {
  const rounds = useRounds()
  const known = useMemo(() => {
    const by = new Map<string, string>()
    for (const r of rounds ?? []) for (const p of r.partners ?? []) if (!by.has(p.name)) by.set(p.name, showHcp(p.hcp))
    return by
  }, [rounds])
  const set = (id: string, patch: Partial<PartnerDraft>) => onChange(value.map(p => (p.id === id ? { ...p, ...patch } : p)))
  return (
    <div className="space-y-2">
      {value.map((p, i) => (
        <div key={p.id} className="flex items-center gap-2">
          <input className={cx(inputCls, 'min-w-0 flex-1')} aria-label={`Player ${i + 2} name`} list="ng-partners" value={p.name} placeholder={`Player ${i + 2}`} maxLength={24} onChange={e => set(p.id, { name: e.target.value, ...(!p.hcp && known.get(e.target.value) ? { hcp: known.get(e.target.value)! } : {}) })} />
          <input className={cx(inputCls, '!w-20 shrink-0 text-center')} aria-label={`Player ${i + 2} course handicap`} value={p.hcp} placeholder="Hcp" inputMode="text" maxLength={4} onChange={e => set(p.id, { hcp: e.target.value })} />
          <button type="button" aria-label={`Remove player ${i + 2}`} onClick={() => onChange(value.filter(x => x.id !== p.id))} className="grid size-11 shrink-0 place-items-center rounded-xl text-silver-400 active:bg-white/5"><X className="size-4" /></button>
        </div>
      ))}
      <datalist id="ng-partners">{[...known.keys()].slice(0, 30).map(n => <option key={n} value={n} />)}</datalist>
      {value.length < 3 && (
        <button type="button" onClick={() => onChange([...value, { id: uid(), name: '', hcp: '' }])} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 text-sm font-medium text-silver-300">
          <UserPlus className="size-4" aria-hidden /> Add a player
        </button>
      )}
    </div>
  )
}

/** Match play and skins with a handicap box left empty are played level: say so before the round, not after. */
export function LevelNotice({ game, mine, players }: { game: GameId; mine: string; players: PartnerDraft[] }) {
  const named = players.filter(p => p.name.trim())
  const blank = [...(mine.trim() ? [] : ['you']), ...named.filter(p => !p.hcp.trim()).map(p => p.name.trim())]
  if ((game !== 'match' && game !== 'skins') || !named.length || !blank.length || blank.length === named.length + 1) return null
  return <Notice>No handicap for {blank.join(' and ')}, so everyone plays level. Fill in every handicap to give strokes (0 for scratch).</Notice>
}

/** Checks the typed players. Rows left empty are dropped. */
export function readPartners(ds: PartnerDraft[]): { list: Omit<Partner, 'strokes'>[]; error?: string } {
  const list: Omit<Partner, 'strokes'>[] = []
  for (const d of ds) {
    if (!d.name.trim() && !d.hcp.trim()) continue
    if (!d.name.trim()) return { list, error: 'Give every player a name.' }
    const hcp = parseHcp(d.hcp)
    if (hcp === undefined) return { list, error: `${d.name.trim()}'s handicap must be a whole number (use + for a plus handicap).` }
    list.push({ id: d.id, name: d.name.trim().slice(0, 24), hcp })
  }
  return { list }
}

/** The player's own course handicap: worked out, and free to change. */
export function PlayingHandicap({ text, onText, suggested, from }: { text: string; onText: (t: string) => void; suggested: number | null; from: string }) {
  const other = suggested != null && text.trim() !== '' && text.trim() !== showHcp(suggested)
  return (
    <div>
    <Field label="Your course handicap" hint={suggested != null ? `Worked out: ${showHcp(suggested) || 0}, from ${from}.` : 'Strokes you get on this course. Leave empty to play without.'}>
      <input className={inputCls} value={text} onChange={e => onText(e.target.value)} placeholder={suggested != null ? showHcp(suggested) : 'e.g. 18'} inputMode="text" maxLength={4} />
    </Field>
      {other && <Button className="mt-2 !h-10 !px-3 text-sm" onClick={() => onText(showHcp(suggested) || '0')}>Use {showHcp(suggested) || 0}</Button>}
    </div>
  )
}

export const suggestHcp = (index: number | null, tee: Round['tee'], par: number, holes: number) => (index == null ? null : courseHandicap(index, tee, par, holes))
export const indexText = (n: number | null) => (n == null ? '—' : formatHandicap(n))
