import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { useProfile } from '../hooks/useData'
import { useBag, useClubData } from '../hooks/useBag'
import { gapping, TYPE_LABEL, TYPE_ORDER } from '../lib/clubs'
import { updateBag, uid } from '../lib/db'
import { fromMetres, toMetres, unitShort } from '../lib/units'
import type { Club, ClubType } from '../lib/types'
import { Badge, Button, Card, Field, Notice, PageHeader, SectionTitle, cx, inputCls } from '../components/ui'

function DistanceInput({ club }: { club: Club }) {
  const { units } = useProfile()
  const shown = club.distance == null ? '' : String(Math.round(fromMetres(club.distance, units)))
  const [v, setV] = useState<string | null>(null)
  const save = () => {
    if (v == null) return
    const n = Number(v.replace(',', '.'))
    const metres = v.trim() === '' ? null : Number.isFinite(n) && n > 0 && n < 450 ? toMetres(n, units) : club.distance
    void updateBag(b => b.map(c => (c.id === club.id ? { ...c, distance: metres } : c)))
    setV(null)
  }
  return (
    <div className="flex items-center gap-1.5">
      <input
        className={cx(inputCls.replace('w-full ', ''), 'h-10 w-[4.5rem] shrink-0 px-2 text-center tabular')}
        inputMode="numeric"
        aria-label={`${club.name} distance in ${units}`}
        placeholder="–"
        value={v ?? shown}
        onChange={e => setV(e.target.value.replace(/[^\d.,]/g, '').slice(0, 5))}
        onBlur={save}
        onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <span className="w-5 text-xs text-silver-400">{unitShort(units)}</span>
    </div>
  )
}

/** Metres: about 20 and 6 yards. */
const WIDE = 18.3
const TIGHT = 5.5

export default function Bag() {
  const bag = useBag()
  const { units } = useProfile()
  const data = useClubData()
  const inBag = bag.filter(c => c.inBag)
  const [showAll, setShowAll] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<ClubType>('wedge')
  const [err, setErr] = useState<string | null>(null)

  const toggle = (id: string) => updateBag(b => b.map(c => (c.id === id ? { ...c, inBag: !c.inBag } : c)))
  const addClub = async (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (n.length < 1) return setErr('Give the club a name, e.g. 52° wedge.')
    await updateBag(b => [...b, { id: 'c-' + uid().slice(0, 8), name: n.slice(0, 24), type, inBag: true, distance: null }])
    setName('')
    setErr(null)
  }

  const gaps = data ? gapping(bag, data.stats) : []
  const visible = showAll ? bag : inBag
  return (
    <>
      <PageHeader title="My Bag" subtitle="Your clubs and how far you hit them." />
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-silver-400">In the bag</div>
          <div className="tabular mt-1 text-[28px] font-semibold leading-none text-white">{inBag.length}<span className="text-base text-silver-400"> / 14</span></div>
        </Card>
        <Card>
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-silver-400">Tracked shots</div>
          <div className="tabular mt-1 text-[28px] font-semibold leading-none text-white">{data?.shots.filter(s => s.reliable).length ?? '–'}</div>
        </Card>
      </div>
      {inBag.length > 14 && <div className="mt-3"><Notice>The rules allow 14 clubs in competition — you have {inBag.length} selected.</Notice></div>}

      <p className="mt-4 text-sm text-silver-400">
        Type your usual carry distance for each club. Clubs you use on the <Link to="/shots" className="font-medium text-silver-200 underline underline-offset-4">Shot Tracker</Link> also show the distance you really hit.
      </p>

      {TYPE_ORDER.map(t => {
        const list = visible.filter(c => c.type === t)
        if (!list.length) return null
        return (
          <div key={t}>
            <SectionTitle>{TYPE_LABEL[t]}</SectionTitle>
            <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
              {list.map(c => {
                const st = data?.stats.get(c.id)
                return (
                  <li key={c.id} className="flex items-center gap-3 px-3.5 py-2.5">
                    <input type="checkbox" checked={c.inBag} onChange={() => void toggle(c.id)} aria-label={`${c.name} in bag`} className="size-5 shrink-0 accent-white" />
                    <div className={cx('min-w-0 flex-1', !c.inBag && 'opacity-50')}>
                      <div className="truncate font-medium text-white">{c.name}</div>
                      {st ? (
                        <div className="text-xs text-silver-400">
                          Tracked <b className="tabular text-silver-200">{Math.round(fromMetres(st.median, units))} {unitShort(units)}</b> · {st.count} shot{st.count === 1 ? '' : 's'}
                          {st.count >= 3 && c.distance == null && (
                            <button type="button" className="ml-2 font-semibold text-silver-100 underline underline-offset-2" onClick={() => void updateBag(b => b.map(x => (x.id === c.id ? { ...x, distance: st.median } : x)))}>
                              Use
                            </button>
                          )}
                        </div>
                      ) : c.id.startsWith('c-') ? (
                        <button type="button" className="inline-flex items-center gap-1 text-xs text-silver-500" onClick={() => void updateBag(b => b.filter(x => x.id !== c.id))}>
                          <Trash2 className="size-3" aria-hidden /> Remove
                        </button>
                      ) : null}
                    </div>
                    {c.type !== 'putter' && c.inBag && <DistanceInput club={c} />}
                    {c.type === 'putter' && <Badge>Putter</Badge>}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}

      {gaps.length >= 2 && (
        <>
          <SectionTitle>Gaps between clubs</SectionTitle>
          <Card>
            <ul className="space-y-2">
              {gaps.map(g => {
                const wide = g.gap != null && g.gap > WIDE && g.club.type !== 'driver'
                const tight = g.gap != null && g.gap < TIGHT
                return (
                  <li key={g.club.id} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 text-sm">
                    <span className="truncate text-silver-200">{g.club.name}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-white/[0.06]"><span className="block h-2 rounded-full bg-silver-300" style={{ width: `${(g.d / gaps[0].d) * 100}%` }} /></span>
                    <span className="tabular w-28 text-right">
                      <b className="text-white">{Math.round(fromMetres(g.d, units))}</b>
                      {g.gap != null && <span className={cx('ml-2 text-xs', wide || tight ? 'font-semibold text-warn' : 'text-silver-500')}>{wide ? 'wide ' : tight ? 'tight ' : 'gap '}{Math.round(fromMetres(g.gap, units))}</span>}
                    </span>
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-silver-500">In {units}. Wide = more than {Math.round(fromMetres(WIDE, units))} to the next club, tight = less than {Math.round(fromMetres(TIGHT, units))}. The driver is left out of “wide”.</p>
          </Card>
        </>
      )}

      <Button variant="ghost" className="mt-4 w-full" onClick={() => setShowAll(s => !s)}>
        {showAll ? 'Show only my clubs' : 'Add or remove clubs'}
      </Button>

      {showAll && (
        <Card className="mt-3">
          <form className="space-y-3" onSubmit={addClub} noValidate>
            <h2 className="font-semibold text-white">Add another club</h2>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Field label="Name">
                <input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. 52° wedge" maxLength={24} />
              </Field>
              <Field label="Type">
                <select className={inputCls} value={type} onChange={e => setType(e.target.value as ClubType)}>
                  {TYPE_ORDER.filter(t => t !== 'putter').map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                </select>
              </Field>
            </div>
            {err && <Notice tone="error">{err}</Notice>}
            <Button type="submit" className="w-full"><Plus className="size-4" aria-hidden /> Add club</Button>
          </form>
        </Card>
      )}
    </>
  )
}
