import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ChevronRight, Plus, X } from 'lucide-react'
import { DRILLS } from '../analysis/drills.ts'
import { FAULTS } from '../analysis/faults.ts'
import { CLUBS, LEVELS, MISSES, VIEWS } from '../analysis/measures.ts'
import type { Drawing } from '../analysis/types.ts'
import { say, sb, signOut } from '../lib/cloud.ts'
import { cloudCoach, demoCoach, type CoachData, type GolferData } from '../lib/coach.ts'
import type { Saved } from '../lib/db.ts'
import type { Assignment, Golfer, Review } from '../lib/rows.ts'
import { before, toast, uid, useStore } from '../lib/store.ts'
import { Btn, cx, Field, Head, More, Note, Sample, Sheet, Sure, Switch, when } from '../ui/bits.tsx'
import { Big, Phases, Trend } from '../ui/Score.tsx'
import { HOT, Moments, SwingPlayer } from '../ui/SwingPlayer.tsx'
import { SignIn } from './Account.tsx'
import { Compare } from './Compare.tsx'
import { FaultBody } from './FaultCard.tsx'
import { Brand, SwingRow } from './Home.tsx'
import { Evidence } from './Report.tsx'
import { Week } from './Train.tsx'

const go = (h: string) => { location.hash = h }
export function CoachApp({ path }: { path: string[] }) {
  const st = useStore(), [api, setApi] = useState<CoachData | null>(null), [role, setRole] = useState<string | null>(null), [busy, setBusy] = useState(false), user = st.session?.user.id
  useEffect(() => { if (api?.demo) return; setApi(user ? cloudCoach(user) : null); setRole(null); if (user) void sb!.from('profiles').select('role').eq('id', user).maybeSingle().then(({ data }) => setRole(data?.role ?? 'player')) }, [user])   // eslint-disable-line
  if (!st.ready) return null
  const demo = <Btn className="mt-3 w-full" disabled={busy} onClick={async () => { setBusy(true); setApi(await demoCoach()); setBusy(false) }}>{busy ? 'Building the sample...' : 'See the dashboard with sample golfers'}</Btn>
  if (!api) return <div className="pt-4"><Brand /><h1 className="mt-8 mb-5 text-3xl">Coach dashboard</h1><SignIn coach />{demo}</div>
  if (!api.demo && role === null) return <p className="py-20 text-center text-silver">Opening...</p>
  if (!api.demo && role !== 'coach') return <div className="pt-4"><Brand /><h1 className="mt-8 mb-3 text-2xl">This is a player account</h1><p className="text-silver">Sign in with your NGShot coach account, or switch this account to coach in NGShot, Profile.</p><Btn className="mt-4 w-full" onClick={() => void signOut()}>Use another account</Btn>{demo}</div>
  const [a, b, c, d] = path
  return a === 'golfer' && b ? <GolferPage key={b} api={api} id={b} tab={c} /> : a === 'review' && b && c ? <ReviewPage key={c} api={api} student={b} id={c} /> : a === 'compare' && b ? <CoachCompare api={api} student={b} a={c} b={d} /> : <Board api={api} />
}
function useLoad<T>(f: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null), [err, setErr] = useState('')
  const run = useCallback(() => { setErr(''); return f().then(setData).catch(e => setErr(say(e))) }, deps)   // eslint-disable-line
  useEffect(() => { void run() }, [run]); return { data, err, run, setData }
}
const Trouble = ({ err, run }: { err: string; run: () => void }) => err ? <Note tone="amber">{err === 'Cloud saving is not switched on yet.' ? 'The database is not set up yet. Run 001_ai_coach.sql in Supabase first.' : err} <button type="button" className="min-h-11 underline underline-offset-4" onClick={run}>Try again</button></Note> : <p className="py-10 text-center text-silver">Loading...</p>

function Board({ api }: { api: CoachData }) {
  const { data, err, run } = useLoad(async () => ({ g: await api.golfers(), s: await api.recent(), code: await api.code() }), [api]), [tab, setTab] = useState<'queue' | 'golfers'>('queue')
  if (!data) return <><Head title="Coach dashboard" /><Trouble err={err} run={run} /></>
  const name = (id?: string) => data.g.find(g => g.student_id === id)?.full_name || 'Golfer', open = data.g.filter(g => g.status === 'approved'), wait = data.g.filter(g => g.status === 'pending'), rest = data.g.filter(g => g.status === 'suspended')
  const todo = data.s.filter(s => !s.reviewed && open.some(g => g.student_id === s.owner)).sort((x, y) => (y.asked ? 1 : 0) - (x.asked ? 1 : 0) || y.at - x.at)
  const act = async (g: Golfer, s: 'approved' | 'suspended' | 'remove') => { try { await api.status(g.student_id, s); await run() } catch (e) { toast(say(e)) } }
  return <><header className="flex items-center justify-between py-4"><Brand />{api.demo ? <Sample /> : <Btn look="quiet" className="-mr-3" onClick={() => void signOut()}>Sign out</Btn>}</header>
    <dl className="grid grid-cols-3 divide-x divide-line border-y border-line py-4 text-center">{([[open.length, 'golfers'], [todo.length, 'to review'], [data.s.filter(s => Date.now() - s.at < 6048e5).length, 'swings, 7 days']] as const).map(([n, t]) => <div key={t} className="flex flex-col-reverse"><dt className="text-sm text-silver">{t}</dt><dd className="num text-4xl font-bold">{n}</dd></div>)}</dl>
    {wait.map(g => <div key={g.student_id} className="mt-4 rounded-2xl border border-lime/50 p-4"><p><b className="font-semibold">{g.full_name || 'A golfer'}</b> wants to join. {when(g.requested_at)}.</p><div className="mt-3 flex gap-2"><Btn look="main" className="flex-1" onClick={() => act(g, 'approved')}><Check size={18} />Approve</Btn><Btn onClick={() => act(g, 'remove')}><X size={18} />Decline</Btn></div></div>)}
    <div className="mt-5 grid grid-cols-2 rounded-full bg-panel p-1" role="group">{([['queue', 'To review'], ['golfers', 'Golfers']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={cx('min-h-11 rounded-full font-semibold', tab === k ? 'bg-ink text-black' : 'text-silver')}>{t}</button>)}</div>
    {tab === 'queue' ? todo.length ? <div className="mt-2">{todo.map(s => <SwingRow key={s.id} s={s} href={`#/review/${s.owner}/${s.id}`} right={<span className="block text-sm"><b className="font-semibold">{name(s.owner)}</b>{s.asked && <span className="ml-2 text-lime">Asked for a review</span>}</span>} />)}</div> : <p className="py-10 text-center text-silver">Nothing to review. New shared swings show up here.</p>
      : <><ul className="mt-2">{[...open, ...rest].map(g => { const mine = data.s.filter(s => s.owner === g.student_id), sc = mine.filter(s => s.report.score !== null), prev = sc[0] && before(sc[0], sc), dlt = prev ? sc[0].report.score! - prev.report.score! : null; return <li key={g.student_id}><a href={`#/golfer/${g.student_id}`} className="flex min-h-18 items-center gap-3 border-b border-line py-3"><span className="min-w-0 flex-1"><b className="block font-semibold">{g.full_name || 'Golfer'}</b><span className="block text-sm text-silver">{g.status === 'suspended' ? 'Paused' : mine.length ? `${mine.length} swings, last ${when(mine[0].at, true)}` : 'No swings yet'}</span></span>{sc[0] && <span className="text-right"><span className="num block text-3xl leading-none font-bold">{sc[0].report.score}</span>{dlt !== null && <span className={cx('num text-sm', dlt > 0 ? 'text-lime' : 'text-silver')}>{dlt > 0 ? '+' : ''}{dlt} since last</span>}</span>}<ChevronRight className="text-silver" /></a></li> })}</ul>
        <div className="mt-6 rounded-2xl bg-panel p-4"><p className="font-semibold">Your coach code</p><p className="num wide mt-1 text-4xl font-bold tracking-widest">{data.code ?? '–'}</p><p className="mt-1 text-sm text-silver">A golfer signs in, opens My golf and types this. You approve them here. The same code works in NGShot.</p>{!data.code && <Btn className="mt-3" onClick={async () => { try { await api.newCode(); await run() } catch (e) { toast(say(e)) } }}>Make my code</Btn>}</div></>}</>
}
const DRILL_NAMES = Object.fromEntries(Object.entries(DRILLS).map(([k, d]) => [k, d.name]))
function GiveDrill({ api, student, swing, drill, onDone, onClose }: { api: CoachData; student: string; swing?: string; drill?: string; onDone: () => void; onClose: () => void }) {
  const [k, setK] = useState(drill ?? 'step'), [note, setNote] = useState(''), [reps, setReps] = useState(DRILLS[drill ?? 'step'].reps), [per, setPer] = useState(DRILLS[drill ?? 'step'].perWeek)
  return <Sheet title="Give a drill" onClose={onClose}><div className="space-y-4"><Field label="Drill"><select className="field" value={k} onChange={e => { setK(e.target.value); setReps(DRILLS[e.target.value].reps); setPer(DRILLS[e.target.value].perWeek) }}>{Object.entries(DRILL_NAMES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field><p className="text-sm text-silver">{DRILLS[k].purpose}</p>
    <Field label="Repetitions"><input className="field" maxLength={120} value={reps} onChange={e => setReps(e.target.value)} /></Field><Field label="Times a week"><input className="field" type="number" inputMode="numeric" min={1} max={14} value={per} onChange={e => setPer(+e.target.value)} /></Field><Field label="Note to the golfer"><textarea className="field" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></Field>
    <Btn look="main" className="w-full" onClick={async () => { try { await api.addDrill({ id: uid(), student_id: student, programme_id: null, analysis_id: swing ?? null, drill: k, note: note.trim(), reps: reps.trim(), per_week: Math.max(1, Math.min(14, per || 3)), status: 'active' }); toast('Drill sent.'); onDone(); onClose() } catch (e) { toast(say(e)) } }}>Give this drill</Btn></div></Sheet>
}
function NewProgramme({ api, student, onDone, onClose }: { api: CoachData; student: string; onDone: () => void; onClose: () => void }) {
  const [title, setTitle] = useState(''), [goal, setGoal] = useState(''), [weeks, setWeeks] = useState(4), [set, setSet] = useState<string[]>([])
  return <Sheet title="New programme" onClose={onClose}><div className="space-y-4"><Field label="Name"><input className="field" maxLength={120} placeholder="Example: Get to the lead foot" value={title} onChange={e => setTitle(e.target.value)} /></Field><Field label="Goal"><textarea className="field" rows={2} maxLength={1000} value={goal} onChange={e => setGoal(e.target.value)} /></Field><Field label="Weeks"><input className="field" type="number" inputMode="numeric" min={1} max={52} value={weeks} onChange={e => setWeeks(+e.target.value)} /></Field>
    <fieldset><legend className="mb-2 font-semibold">Drills, in order</legend><div className="flex flex-wrap gap-2">{Object.entries(DRILL_NAMES).map(([k, t]) => { const i = set.indexOf(k); return <button key={k} type="button" aria-pressed={i >= 0} onClick={() => setSet(i >= 0 ? set.filter(x => x !== k) : [...set, k])} className={cx('min-h-11 rounded-full border px-3.5 text-sm font-medium', i >= 0 ? 'border-lime bg-lime text-black' : 'border-edge')}>{i >= 0 && <span className="num mr-1">{i + 1}</span>}{t}</button> })}</div></fieldset>
    <Btn look="main" className="w-full" disabled={!title.trim() || !set.length} onClick={async () => { const pid = uid(); try { await api.addProgramme({ id: pid, student_id: student, title: title.trim(), goal: goal.trim(), weeks: Math.max(1, Math.min(52, weeks || 4)), starts_on: new Date().toISOString().slice(0, 10), status: 'active' }, set.map((k): Assignment => ({ id: uid(), student_id: student, programme_id: pid, analysis_id: null, drill: k, note: '', reps: DRILLS[k].reps, per_week: DRILLS[k].perWeek, status: 'active' }))); toast('Programme started.'); onDone(); onClose() } catch (e) { toast(say(e)) } }}>Start programme</Btn></div></Sheet>
}
function GolferPage({ api, id }: { api: CoachData; id: string; tab?: string }) {
  const { data, err, run } = useLoad(async () => ({ ...(await api.golfer(id)), g: (await api.golfers()).find(g => g.student_id === id) }), [api, id]), [sheet, setSheet] = useState<'drill' | 'prog' | null>(null)
  if (!data) return <><Head title="Golfer" back="#/" /><Trouble err={err} run={run} /></>
  const { g, me } = data, from = Date.now() - 6048e5, week = (d: string) => data.practice.filter(p => p.drill === d && +new Date(p.done_on) >= from).length, act = data.assignments.filter(a => a.status === 'active')
  const upd = async (f: Promise<void>, t: string) => { try { await f; toast(t); await run() } catch (e) { toast(say(e)) } }
  const Dr = ({ a }: { a: Assignment }) => <li className="flex min-h-14 items-center gap-3 border-b border-line py-2"><span className="flex-1"><b className="block font-semibold">{DRILL_NAMES[a.drill] ?? a.drill}</b><span className="block text-sm text-silver">{week(a.drill)} of {a.per_week} this week{a.note && `. ${a.note}`}</span></span><Btn look="quiet" onClick={() => void upd(api.saveDrill(a.id, { status: 'done' }), 'Drill closed.')}>Close</Btn></li>
  return <><Head title={g?.full_name || 'Golfer'} back="#/" sub={me ? `${LEVELS[me.level]}${me.miss ? `, misses ${MISSES[me.miss].toLowerCase()}` : ''}${me.mobility === 'limited' ? ', stiff or injured' : ''}` : undefined}>{api.demo && <Sample />}</Head>
    {me?.goal && <p className="mb-4 text-silver">Goal: {me.goal}</p>}
    <Trend swings={data.swings} onOpen={s => go(`#/review/${id}/${s}`)} />
    <section className="mt-7"><div className="flex items-center justify-between"><h2 className="text-lg">Swings</h2>{data.swings.length > 1 && <a href={`#/compare/${id}`} className="flex min-h-11 items-center text-sm text-silver underline underline-offset-4">Compare two</a>}</div>{data.swings.map(s => <SwingRow key={s.id} s={s} href={`#/review/${id}/${s.id}`} right={<span className="block text-sm text-silver">{data.reviews.some(r => r.analysis_id === s.id && r.published) ? 'Reviewed' : data.reviews.some(r => r.analysis_id === s.id) ? 'Draft review' : 'Not reviewed'}</span>} />)}{!data.swings.length && <p className="py-4 text-silver">No shared swings yet.</p>}</section>
    <section className="mt-7"><h2 className="text-lg">Training</h2><Week practice={data.practice} />
      {data.programmes.filter(p => p.status === 'active').map(p => <div key={p.id} className="mt-5"><p className="flex items-center justify-between gap-3"><b className="text-lg font-semibold">{p.title}</b><Btn look="quiet" className="-mr-3" onClick={() => void upd(api.saveProgramme(p.id, { status: 'done' }), 'Programme finished.')}>Finish</Btn></p><p className="text-sm text-silver">{p.weeks} weeks from {when(p.starts_on, true)}. {p.goal}</p><ul>{act.filter(a => a.programme_id === p.id).map(a => <Dr key={a.id} a={a} />)}</ul></div>)}
      <ul className="mt-3">{act.filter(a => !a.programme_id).map(a => <Dr key={a.id} a={a} />)}</ul>
      <div className="mt-4 grid grid-cols-2 gap-2"><Btn onClick={() => setSheet('drill')}><Plus size={18} />Drill</Btn><Btn onClick={() => setSheet('prog')}><Plus size={18} />Programme</Btn></div>
      {data.programmes.some(p => p.status === 'done') && <More title="Finished programmes"><ul className="text-silver">{data.programmes.filter(p => p.status === 'done').map(p => <li key={p.id} className="py-1">{p.title}, {when(p.starts_on, true)}</li>)}</ul></More>}</section>
    {g && <Btn look="quiet" className="mt-6 w-full" onClick={() => void upd(api.status(id, g.status === 'suspended' ? 'approved' : 'suspended'), g.status === 'suspended' ? 'Golfer is active again.' : 'Paused. You can no longer see their swings.')}>{g.status === 'suspended' ? 'Make active again' : 'Pause this golfer'}</Btn>}
    {sheet === 'drill' && <GiveDrill api={api} student={id} onDone={run} onClose={() => setSheet(null)} />}{sheet === 'prog' && <NewProgramme api={api} student={id} onDone={run} onClose={() => setSheet(null)} />}</>
}
function CoachCompare({ api, student, a, b }: { api: CoachData; student: string; a?: string; b?: string }) {
  const { data, err, run, setData } = useLoad(() => api.golfer(student), [api, student])
  return <><Head title="Compare" back={`#/golfer/${student}`} />{data ? <Compare list={data.swings} a={a} b={b} load={async s => { const f = await api.pictures(s); setData(d => d && ({ ...d, swings: d.swings.map(x => x.id === f.id ? f : x) } as GolferData)); return f }} onPick={(x, y) => go(`#/compare/${student}/${x}/${y}`)} /> : <Trouble err={err} run={run} />}</>
}
function ReviewPage({ api, student, id }: { api: CoachData; student: string; id: string }) {
  const { data, err, run, setData } = useLoad(async () => { const d = await api.golfer(student), s = d.swings.find(x => x.id === id); if (!s) throw new Error('That swing is no longer shared.'); return { s, r: d.reviews.find(r => r.analysis_id === id), name: (await api.golfers()).find(g => g.student_id === student)?.full_name || 'Golfer' } }, [api, id])
  const [r, setR] = useState<Review | null>(null), [frame, setFrame] = useState(-1), [hot, setHot] = useState<number[]>([]), [pic, setPic] = useState(''), [drill, setDrill] = useState<string | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { if (!data || r) return; setR(data.r ?? { analysis_id: id, student_id: student, published: false, verdict: 'agree', focus: '', hidden_faults: [], advice: {}, comment: '', drawings: [] }); if (!data.s.frames.length) api.pictures(data.s).then(s => setData(d => d && { ...d, s })).catch(e => setPic(say(e))) }, [data])   // eslint-disable-line
  const s = data?.s as Saved | undefined, faults = useMemo(() => s?.report.faults ?? [], [s])
  if (!s || !r) return <><Head title="Review" back="#/" /><Trouble err={err} run={run} /></>
  const main = r.focus || faults.find(f => !r.hidden_faults.includes(f.id))?.id, up = (p: Partial<Review>) => setR({ ...r, ...p }), i = frame < 0 ? s.pos[faults[0]?.at ?? 'top'] : frame
  const store = async (published: boolean) => { setBusy(true); const changed = !!r.focus && r.focus !== faults[0]?.id || !!r.hidden_faults.length || Object.values(r.advice).some(x => x.trim()); const n: Review = { ...r, published, verdict: changed ? 'adjusted' : 'agree', advice: Object.fromEntries(Object.entries(r.advice).filter(([, v]) => v.trim())), comment: r.comment.trim() }; try { await api.saveReview(n); setR(n); toast(published ? 'Sent to the golfer.' : 'Draft saved. The golfer cannot see it.') } catch (e) { toast(say(e)) } setBusy(false) }
  return <><Head title={data!.name} back={`#/golfer/${student}`} sub={`${CLUBS[s.club]}, ${VIEWS[s.view].toLowerCase()}, ${when(s.at, true)}`}>{api.demo && <Sample />}</Head>
    {s.frames.length ? <><SwingPlayer swing={s} frame={i} onFrame={n => { setFrame(n); if (hot.length) setHot([]) }} hot={hot} coach={s.drawings} mark="coach" draw={r.drawings} onDraw={(d: Drawing[]) => up({ drawings: d })} /><Moments swing={s} frame={i} onFrame={setFrame} /></> : <div className="grid h-60 place-items-center rounded-xl bg-panel text-silver">{pic || 'Getting the pictures...'}</div>}
    <div className="mt-3"><Big report={s.report} /></div>{s.report.quality.notes.map(n => <div key={n} className="mt-2"><Note tone="amber">{n}</Note></div>)}
    <section className="mt-7"><h2 className="text-lg">What the AI said</h2><p className="mb-1 text-sm text-silver">Hide what you disagree with, choose what comes first, add your own words.</p>
      {!faults.length && <p className="py-3 text-silver">No clear fault from this angle.</p>}
      {faults.map(f => { const off = r.hidden_faults.includes(f.id); return <More key={f.id} title={<span className={cx(off && 'text-dim line-through')}>{FAULTS[f.id].name}{main === f.id && !off && <span className="ml-2 text-sm text-lime">First</span>}</span>} right={<Sure c={f.confidence} />}>
        <Switch on={!off} onChange={v => up({ hidden_faults: v ? r.hidden_faults.filter(x => x !== f.id) : [...r.hidden_faults, f.id], focus: !v && r.focus === f.id ? '' : r.focus })}>Show this to the golfer</Switch>{!off && main !== f.id && <Btn onClick={() => up({ focus: f.id })}>Make this the first thing to fix</Btn>}
        {!off && <div className="mt-4"><Field label="Your own advice"><textarea className="field" rows={3} maxLength={1500} value={r.advice[f.id] ?? ''} onChange={e => up({ advice: { ...r.advice, [f.id]: e.target.value } })} /></Field></div>}
        <div className="mt-5"><FaultBody coach f={f} report={s.report} onShow={s.frames.length ? () => { setHot(HOT[f.seen[0].key] ?? []); setFrame(s.pos[f.at]); scrollTo({ top: 0, behavior: 'smooth' }) } : undefined} /></div><Btn className="mt-3 w-full" onClick={() => setDrill(FAULTS[f.id].drill)}><Plus size={18} />Give a drill for this</Btn></More> })}</section>
    <section className="mt-6"><Field label="Comment for the golfer" hint={r.drawings.length ? `${r.drawings.length === 1 ? 'Your drawing goes' : `Your ${r.drawings.length} drawings go`} with it.` : 'You can also draw on the video with the pen.'}><textarea className="field" rows={4} maxLength={4000} value={r.comment} onChange={e => up({ comment: e.target.value })} /></Field>
      <div className="mt-3 grid gap-2"><Btn look="main" disabled={busy} onClick={() => void store(true)}>{r.published ? 'Send the changes' : 'Send review'}</Btn><div className="grid grid-cols-2 gap-2"><Btn disabled={busy} onClick={() => void store(false)}>{r.published ? 'Take it back' : 'Save draft'}</Btn><Btn onClick={() => setDrill(main ? FAULTS[main].drill : 'step')}><Plus size={18} />Give a drill</Btn></div></div>{r.published && <p className="mt-2 text-center text-sm text-silver">The golfer can see this review.</p>}</section>
    <section className="mt-8"><h2 className="mb-1 text-lg">Readings</h2><Phases report={s.report} /><Evidence s={s} /></section>
    {drill && <GiveDrill api={api} student={student} swing={id} drill={drill} onDone={() => undefined} onClose={() => setDrill(null)} />}</>
}
