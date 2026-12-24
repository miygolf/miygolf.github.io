import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, CloudOff, CloudUpload, Plus } from 'lucide-react'
import { DRILLS } from '../analysis/drills.ts'
import { FAULTS } from '../analysis/faults.ts'
import { CLUBS, VIEWS } from '../analysis/measures.ts'
import { scoreWord } from '../analysis/score.ts'
import { swing, TIMES } from '../figure/rig.ts'
import type { Saved } from '../lib/db.ts'
import { samplePlayer } from '../lib/samples.ts'
import { before, get, set, useStore } from '../lib/store.ts'
import { Btn, cx, Sample, when } from '../ui/bits.tsx'
import { Figure } from '../ui/Figure.tsx'
import { Trend } from '../ui/Score.tsx'
import { edited } from './Report.tsx'
import { nextDrills, Week } from './Train.tsx'

const HERO = { track: swing(), from: 0.3, to: TIMES.end, speed: 0.4, trail: true, look: { view: 'face' as const, tall: 2.2 } }
export const Brand = () => <p className="wide text-[.95rem] leading-tight font-bold tracking-tight">Iqbal Yusoff<span className="block text-xs font-medium text-silver">Personal golf coach</span></p>

export function Thumb({ s, className }: { s: Saved; className?: string }) {
  const [url, setUrl] = useState(''), b = s.frames[s.pos.top]?.b
  useEffect(() => { if (!b) { setUrl(''); return } const u = URL.createObjectURL(b); setUrl(u); return () => URL.revokeObjectURL(u) }, [b])
  return <span className={cx('grid shrink-0 place-items-center overflow-hidden rounded-lg bg-raised', className ?? 'size-14')}>{url ? <img src={url} alt="" className="size-full object-cover" style={{ objectPosition: '50% 35%' }} /> : <span className="text-xs text-dim">Cloud</span>}</span>
}
export function SwingRow({ s, href, right }: { s: Saved; href: string; right?: React.ReactNode }) {
  const f = s.report.faults[0]
  return <a href={href} className="flex min-h-20 items-center gap-3 border-b border-line py-2.5 transition-colors hover:bg-panel"><Thumb s={s} /><span className="min-w-0 flex-1"><span className="block font-semibold">{CLUBS[s.club]}, {VIEWS[s.view].toLowerCase()}</span><span className="block truncate text-sm text-silver">{when(s.at)}. {f ? FAULTS[f.id].name : s.report.score === null ? 'Not enough to score' : 'No clear fault'}</span>{right}</span><span className="num text-3xl font-bold">{s.report.score ?? '–'}</span></a>
}
export function Home() {
  const st = useStore(), [all, setAll] = useState(false), [busy, setBusy] = useState(false), scored = useMemo(() => st.swings.filter(s => s.report.score !== null), [st.swings])
  const demo = async () => { setBusy(true); const d = await samplePlayer(); set({ ...d, demo: true, reviews: d.reviews!, session: get().session }); scrollTo(0, 0) }
  const last = st.swings[0]
  if (!last) return <div className="flex min-h-[calc(100dvh-7rem)] flex-col pt-4 pb-2"><Brand />
    <Figure scene={HERO} label="A golfer swinging, illustration" className="min-h-56 w-full flex-1" />
    <h1 className="wide mt-4 text-[min(8.6vw,2.4rem)] leading-[1.06] font-bold tracking-tight"><span className="block">Film your swing.</span><span className="block">Get your score.</span><span className="block text-lime">Know what to fix.</span></h1>
    <a href="#/new" className="mt-6 flex min-h-14 items-center justify-center rounded-full bg-lime px-6 text-lg font-bold text-black transition-transform active:scale-[.98]">Check my swing</a>
    <Btn look="quiet" className="mt-1" onClick={demo} disabled={busy}>{busy ? 'Building the sample...' : 'See a sample first'}</Btn>
    <p className="text-center text-sm text-dim">Free. No account needed. Your video stays on your phone.</p></div>
  const prev = before(last, st.swings), f = edited(last, st.reviews.find(r => r.analysis_id === last.id))[0], next = nextDrills(st)[0], waiting = st.swings.filter(s => s.upload === 'waiting' || s.upload === 'failed').length
  const news = st.reviews.find(r => st.swings.some(s => s.id === r.analysis_id && s.reviewed && Date.now() - s.reviewed < 14 * 864e5)), counts = Object.entries(st.swings.slice(0, 10).flatMap(s => s.report.faults.slice(0, 2)).reduce<Record<string, number>>((a, x) => ({ ...a, [x.id]: (a[x.id] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).slice(0, 3)
  return <><header className="flex items-center justify-between py-4"><Brand />{st.demo ? <Sample /> : st.session && st.share && waiting > 0 && <span className="flex items-center gap-1.5 text-sm text-silver">{st.sync === 'error' || st.sync === 'off' ? <CloudOff size={16} /> : <CloudUpload size={16} />}{waiting} to save online</span>}</header>
    <a href={`#/swing/${last.id}`} className="-mx-4 block bg-panel px-4 pt-4 pb-5"><span className="flex items-end justify-between gap-3"><span><span className="text-sm text-silver">Latest: {CLUBS[last.club].toLowerCase()}, {when(last.at, true)}</span><span className="num wide mt-2 block text-[6.5rem] leading-[.78] font-bold">{last.report.score ?? '–'}</span></span><Thumb s={last} className="h-32 w-24" /></span>
      <span className="mt-4 flex items-center justify-between"><span className="font-semibold">{last.report.score === null ? 'Not enough to score' : scoreWord(last.report.score)}</span>{prev && last.report.score !== null && <span className="text-sm text-silver">Last {VIEWS[last.view].toLowerCase()} {prev.report.score} <b className={cx('font-semibold', last.report.score > prev.report.score! && 'text-lime')}>({last.report.score > prev.report.score! ? '+' : ''}{last.report.score - prev.report.score!})</b></span>}</span></a>
    {news && <a href={`#/swing/${news.analysis_id}`} className="mt-4 flex min-h-14 items-center gap-3 rounded-xl border border-lime/50 px-4 py-2"><span className="flex-1"><b className="font-semibold">{news.coach_name || 'Your coach'} reviewed a swing</b></span><ChevronRight size={20} className="text-silver" /></a>}
    {f && <a href={`#/swing/${last.id}`} className="mt-5 block"><span className="text-sm font-semibold text-lime">Fix this first</span><span className="flex items-center justify-between"><span className="text-2xl font-bold">{FAULTS[f.id].name}</span><ChevronRight className="text-silver" /></span><span className="mt-0.5 block text-silver">{FAULTS[f.id].fix}</span></a>}
    {next && <a href={`#/drill/${next.drill}${next.id ? '/' + next.id : ''}`} className="mt-5 block rounded-2xl bg-raised p-4"><span className="flex items-center justify-between gap-3"><span><span className="block text-sm text-silver">{next.id ? 'From your coach' : 'Your drill'}</span><span className="block text-lg font-semibold">{DRILLS[next.drill]?.name}</span></span><ChevronRight className="text-silver" /></span><Week practice={st.practice} /></a>}
    {scored.length > 1 && <section className="mt-7"><Trend swings={scored} onOpen={id => { location.hash = `#/swing/${id}` }} /></section>}
    {counts.length > 1 && <section className="mt-7"><h2 className="text-lg">What keeps coming up</h2><ul className="mt-1">{counts.map(([id, n]) => <li key={id}><a href={`#/fault/${id}`} className="flex min-h-12 items-center justify-between border-b border-line"><span>{FAULTS[id].name}</span><span className="text-sm text-silver">{n} of the last {Math.min(10, st.swings.length)}</span></a></li>)}</ul></section>}
    <section className="mt-7"><div className="flex items-center justify-between"><h2 className="text-lg">Your swings</h2>{st.swings.length > 1 && <a href="#/compare" className="flex min-h-11 items-center text-sm text-silver underline underline-offset-4">Compare two</a>}</div>{(all ? st.swings : st.swings.slice(0, 5)).map(s => <SwingRow key={s.id} s={s} href={`#/swing/${s.id}`} />)}{!all && st.swings.length > 5 && <Btn look="quiet" className="w-full" onClick={() => setAll(true)}>Show all {st.swings.length}</Btn>}</section>
    <a href="#/new" className="mt-6 flex min-h-14 items-center justify-center gap-2 rounded-full border border-edge font-semibold"><Plus size={20} />Check another swing</a></>
}
