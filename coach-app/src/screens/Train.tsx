import { useState } from 'react'
import { Check, ChevronRight, Undo2 } from 'lucide-react'
import { DRILLS } from '../analysis/drills.ts'
import { FAULTS } from '../analysis/faults.ts'
import { DEMOS, PAIRS } from '../figure/scenes.ts'
import type { Assignment, Practice } from '../lib/rows.ts'
import { logPractice, toast, undoPractice, useStore, type State } from '../lib/store.ts'
import { Btn, cx, Head, Note, when } from '../ui/bits.tsx'
import { Figure } from '../ui/Figure.tsx'
import { edited } from './Report.tsx'
import { WrongRight } from './FaultCard.tsx'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const days = () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d })
/** Coach's drills first, then the drill for the main fault. */
export function nextDrills(st: State): { drill: string; id?: string; a?: Assignment; why?: string }[] {
  const set = st.assignments.filter(a => a.status === 'active').map(a => ({ drill: a.drill, id: a.id, a })), last = st.swings[0]
  const own = last ? edited(last, st.reviews.find(r => r.analysis_id === last.id)).slice(0, 2).map(f => ({ drill: FAULTS[f.id].drill, why: FAULTS[f.id].name })) : []
  return [...set, ...own.filter((o, i) => !set.some(a => a.drill === o.drill) && own.findIndex(q => q.drill === o.drill) === i)]
}
export function Week({ practice }: { practice: Practice[] }) {
  const done = new Set(practice.map(p => p.done_on)), n = days().filter(d => done.has(iso(d))).length
  return <span className="mt-3 flex items-end gap-1.5" role="img" aria-label={`Practised ${n} of the last 7 days`}>{days().map(d => { const on = done.has(iso(d)); return <span key={+d} className="flex-1 text-center text-xs text-dim"><i className={cx('mb-1 block h-2 rounded-full', on ? 'bg-lime' : 'bg-edge')} />{d.toLocaleDateString('en-GB', { weekday: 'narrow' })}</span> })}</span>
}
function DrillRow({ drill, note, href, count, per }: { drill: string; note?: string; href: string; count: number; per: number }) {
  const d = DRILLS[drill]; if (!d) return null
  return <a href={href} className="flex min-h-20 items-center gap-3 border-b border-line py-2.5"><span className="size-16 shrink-0 overflow-hidden rounded-lg bg-panel"><Figure scene={DEMOS[d.demo]} still label="" className="size-full" /></span><span className="min-w-0 flex-1"><span className="block font-semibold">{d.name}</span>{note && <span className="block text-sm text-silver">{note}</span>}<span className="block text-sm text-dim">{count} of {per} this week</span></span>{count >= per ? <Check className="text-lime" aria-label="Done for this week" /> : <ChevronRight className="text-silver" />}</a>
}
export const weekCount = (p: Practice[], drill: string) => { const from = iso(days()[0]); return p.filter(x => x.drill === drill && x.done_on >= from).length }
export function Train() {
  const st = useStore(), list = nextDrills(st), prog = st.programmes.filter(p => p.status === 'active'), loose = list.filter(l => !l.a?.programme_id)
  return <><Head title="Train" />
    <div className="rounded-2xl bg-panel p-4"><p className="flex items-baseline justify-between"><span className="font-semibold">Last 7 days</span><span className="text-sm text-silver">{st.practice.length} drills logged in all</span></p><Week practice={st.practice} /></div>
    {prog.map(p => { const wk = Math.min(p.weeks, Math.max(1, Math.floor((Date.now() - +new Date(p.starts_on)) / 6048e5) + 1)); return <section key={p.id} className="mt-7"><p className="text-sm font-semibold text-lime">From your coach. Week {wk} of {p.weeks}</p><h2 className="text-2xl">{p.title}</h2>{p.goal && <p className="mt-1 text-silver">{p.goal}</p>}<div className="mt-2">{list.filter(l => l.a?.programme_id === p.id).map(l => <DrillRow key={l.id} drill={l.drill} note={l.a!.note} href={`#/drill/${l.drill}/${l.id}`} count={weekCount(st.practice, l.drill)} per={l.a!.per_week} />)}</div></section> })}
    {!!loose.length && <section className="mt-7"><h2 className="text-lg">{prog.length ? 'Also for you' : 'Start here'}</h2>{loose.map((l, i) => <DrillRow key={i} drill={l.drill} note={l.a ? l.a.note || 'From your coach' : `For: ${l.why!.toLowerCase()}`} href={`#/drill/${l.drill}${l.id ? '/' + l.id : ''}`} count={weekCount(st.practice, l.drill)} per={l.a?.per_week ?? DRILLS[l.drill].perWeek} />)}</section>}
    {!list.length && <div className="mt-7"><Note>{st.swings.length ? 'No clear fault to work on. Keep checking your swing, or pick any drill below.' : 'Check a swing first. Your drills will be chosen from it.'}</Note>{!st.swings.length && <a href="#/new" className="mt-3 flex min-h-12 items-center justify-center rounded-full bg-lime font-semibold text-black">Check my swing</a>}</div>}
    {!!st.practice.length && <section className="mt-7"><h2 className="text-lg">Practice log</h2><ul>{st.practice.slice(0, 8).map(p => <li key={p.id} className="flex min-h-12 items-center gap-3 border-b border-line"><span className="flex-1">{DRILLS[p.drill]?.name ?? p.drill}</span>{p.feel && <span className="text-sm text-silver">Felt {p.feel}/5</span>}<span className="w-24 text-right text-sm text-silver">{when(p.done_on + 'T12:00')}</span></li>)}</ul></section>}
    <section className="mt-7 grid gap-2"><a href="#/library" className="flex min-h-14 items-center justify-between rounded-xl bg-panel px-4 font-semibold">All drills and faults<ChevronRight className="text-silver" /></a></section></>
}
export function DrillScreen({ id, task }: { id: string; task?: string }) {
  const st = useStore(), d = DRILLS[id], a = st.assignments.find(x => x.id === task), [feel, setFeel] = useState<number | null>(null), today = st.practice.find(p => p.drill === id && p.done_on === iso(new Date()))
  if (!d) return <Head title="Drill not found" back="#/library" />
  const S = ({ t, children }: { t: string; children: React.ReactNode }) => <section className="mt-6"><h2 className="mb-1.5 text-lg">{t}</h2>{children}</section>
  return <><Head title={d.name} back={() => history.back()} sub={d.coach ? "From Coach Iqbal's lessons" : undefined} />
    <figure><Figure scene={DEMOS[d.demo]} label={`${d.name}, illustration`} className="mx-auto aspect-square w-full rounded-2xl bg-panel" /><figcaption className="mt-1.5 text-sm text-dim">Illustration. Tap to hold it still. Circle shows the part to watch.</figcaption></figure>
    <p className="mt-4 text-lg">{d.purpose}</p>
    {a && (a.note || a.reps) && <div className="mt-4 rounded-xl bg-raised px-4 py-3"><p className="text-sm font-semibold text-lime">From your coach</p><p className="whitespace-pre-line">{[a.note, a.reps].filter(Boolean).join('\n')}</p></div>}
    <S t="How to do it"><ol className="space-y-2.5">{d.steps.map((s, i) => <li key={i} className="flex gap-3"><span className="num w-5 shrink-0 text-right font-bold text-lime">{i + 1}</span><span>{s}</span></li>)}</ol></S>
    <S t="How much"><p>{a?.reps || d.reps} {a?.per_week ?? d.perWeek} times a week.</p></S>
    <S t="Common mistakes"><ul className="list-disc space-y-1 pl-5 text-silver marker:text-dim">{d.mistakes.map(m => <li key={m}>{m}</li>)}</ul></S>
    <S t="What should change"><p className="text-silver">{d.expect}</p></S>
    <section className="mt-7 rounded-2xl bg-panel p-4">{today ? <><p className="flex items-center gap-2 font-semibold"><Check className="text-lime" />Logged today</p><p className="num mt-1 text-sm text-silver">{weekCount(st.practice, id)} of {a?.per_week ?? d.perWeek} this week</p><Btn look="quiet" className="-ml-3" onClick={() => undoPractice(today.id)}><Undo2 size={18} />Undo</Btn></>
      : <><h2 className="text-lg">Done it? How did it feel?</h2><div className="mt-3 grid grid-cols-5 gap-2" role="group" aria-label="How it felt, 1 poor to 5 great">{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" aria-pressed={feel === n} onClick={() => setFeel(n)} className={cx('num min-h-12 rounded-xl border text-lg font-semibold', feel === n ? 'border-lime bg-lime text-black' : 'border-edge')}>{n}</button>)}</div><p className="mt-1 flex justify-between text-sm text-dim"><span>Poor</span><span>Great</span></p><Btn look="main" className="mt-3 w-full" onClick={() => { logPractice({ drill: id, assignment_id: a?.id ?? null, feel, note: '' }); toast('Logged. Good work.') }}>Log today's practice</Btn></>}</section></>
}
export function Library() {
  const [tab, setTab] = useState<'drills' | 'faults'>('drills')
  return <><Head title="Learn" /><div className="mb-3 grid grid-cols-2 rounded-full bg-panel p-1" role="group">{([['drills', 'Drills'], ['faults', 'Wrong and right']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={cx('min-h-11 rounded-full font-semibold', tab === k ? 'bg-ink text-black' : 'text-silver')}>{t}</button>)}</div>
    {tab === 'drills' ? <div className="grid grid-cols-2 gap-x-3 gap-y-5">{Object.entries(DRILLS).map(([k, d]) => <a key={k} href={`#/drill/${k}`}><Figure scene={DEMOS[d.demo]} still label="" className="aspect-square w-full rounded-xl bg-panel" /><b className="mt-2 block leading-tight font-semibold">{d.name}</b><span className="mt-0.5 block text-sm leading-snug text-silver">{d.purpose}</span></a>)}</div>
      : <ul>{Object.entries(FAULTS).map(([k, f]) => <li key={k}><a href={`#/fault/${k}`} className="flex min-h-20 items-center gap-3 border-b border-line py-2.5"><span className="size-16 shrink-0 overflow-hidden rounded-lg bg-panel"><Figure scene={PAIRS[k].wrong} still label="" className="size-full" /></span><span className="flex-1"><b className="block font-semibold">{f.name}</b><span className="block text-sm text-silver">{f.what}</span></span><ChevronRight className="text-silver" /></a></li>)}</ul>}</>
}
export function FaultScreen({ id }: { id: string }) {
  const f = FAULTS[id]; if (!f) return <Head title="Not found" back="#/library" />
  return <><Head title={f.name} back={() => history.back()} /><p className="mb-4 text-lg">{f.what}</p><WrongRight id={id} />
    {([['Why it might happen', f.why.join('. ') + '.'], ['What it does to the ball', f.effect], ['What to do', f.fix], ['Feel', f.feel]] as const).map(([t, x]) => <section key={t} className="mt-5"><h2 className="mb-1 text-lg">{t}</h2><p className="text-silver">{x}</p></section>)}
    <a href={`#/drill/${f.drill}`} className="mt-6 flex min-h-16 items-center gap-3 rounded-xl bg-raised px-4"><span className="flex-1"><span className="block text-sm text-silver">Drill</span><span className="block text-lg font-semibold">{DRILLS[f.drill].name}</span></span><ChevronRight className="text-silver" /></a>
    <p className="mt-5 text-sm text-dim">Looking different from a tour player is not a fault. The app only names one when a reading goes past your own guide range.</p></>
}
