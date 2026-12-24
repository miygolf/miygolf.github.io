import { useEffect, useMemo, useRef, useState } from 'react'
import { GitCompareArrows, MessageCircle, Move, Share2, Trash2 } from 'lucide-react'
import { FAULTS } from '../analysis/faults.ts'
import { buildReport } from '../analysis/index.ts'
import { CLUBS, LAUNCH_MONITOR, MEASURES, NOT_SEEN, POSITIONS, ROUGH, VIEWS } from '../analysis/measures.ts'
import type { Anchors } from '../analysis/types.ts'
import { say, sb } from '../lib/cloud.ts'
import type { Saved } from '../lib/db.ts'
import type { Review } from '../lib/rows.ts'
import { before, change, open, remove, set, toast, useStore } from '../lib/store.ts'
import { shareCard } from '../lib/share.ts'
import { Btn, Head, More, Note, Sample, Sheet, Sure, Switch, when } from '../ui/bits.tsx'
import { Big, HowScored, Phases } from '../ui/Score.tsx'
import { HOT, Moments, SwingPlayer } from '../ui/SwingPlayer.tsx'
import { FaultBody } from './FaultCard.tsx'
import { SecondLook } from './SecondLook.tsx'

/** What the player sees after a coach has edited the result. */
export function edited(s: Saved, r?: Review) {
  const list = s.report.faults.filter(f => !r?.hidden_faults.includes(f.id)), i = r?.focus ? list.findIndex(f => f.id === r.focus) : 0
  return i > 0 ? [list[i], ...list.filter((_, n) => n !== i)] : list
}
const NONE: number[] = []
export function Evidence({ s }: { s: Saved }) {
  const { report: r } = s, kind = (k: string) => r.measures.filter(m => MEASURES[m.key].kind === k), P = ({ t, children }: { t: string; children: React.ReactNode }) => <div><h3 className="font-semibold">{t}</h3><div className="mt-1 text-[.95rem] text-silver">{children}</div></div>
  return <More title="What this video can and can't tell"><div className="space-y-5">
    <P t="Seen directly">{kind('observed').map(m => MEASURES[m.key].label).join(', ') || 'Nothing clear enough'}.</P>
    {!!kind('estimated').length && <P t="Estimated from the body points">{kind('estimated').map(m => MEASURES[m.key].label).join(', ')}.</P>}
    {!!Object.keys(r.rough).length && <P t="Rough guide, never scored">{Object.entries(r.rough).map(([k, v]) => `${ROUGH[k]}: about ${v}°`).join('. ')}. One camera can be out by 20° or more on turns.</P>}
    {!!r.unread.length && <P t="Not clear in this video">{r.unread.filter(k => MEASURES[k]).map(k => MEASURES[k].label).join(', ')}.</P>}
    <P t={r.view === 'face' ? 'Needs a down-the-line video' : 'Needs a face-on video'}>{r.club === 'putter' ? 'Putting is checked from face-on only.' : r.view === 'face' ? 'Early extension, posture, hand path coming down.' : 'Sway, weight moving to the lead side, body tilt, lead arm.'}</P>
    {NOT_SEEN.map(([t, why]) => <P key={t} t={t}>{why}</P>)}
    <P t="Needs a launch monitor">{LAUNCH_MONITOR.join(', ')}. An ordinary video cannot measure these, so I don't guess them.</P>
  </div></More>
}
function Adjust({ s, frame, onFrame, onDone, onCancel }: { s: Saved; frame: number; onFrame: (i: number) => void; onDone: (a: Anchors) => void; onCancel: () => void }) {
  const [a, setA] = useState(s.anchors), keys: (keyof Anchors)[] = ['address', 'top', 'impact', 'finish'], [k, setK] = useState<keyof Anchors>('impact')
  const fits = keys.every((q, i) => !i || a[q] > a[keys[i - 1]])
  return <section className="mt-3 rounded-2xl bg-panel p-4" aria-label="Fix the positions"><h2 className="text-lg">Fix the positions</h2><p className="mt-1 text-sm text-silver">Pick a position, move the video to the right picture, then set it. The scores are worked out again.</p>
    <div className="mt-3 grid grid-cols-2 gap-2">{keys.map(q => <button key={q} type="button" aria-pressed={k === q} onClick={() => { setK(q); onFrame(a[q]) }} className={`min-h-12 rounded-xl border px-3 text-left font-medium ${k === q ? 'border-lime' : 'border-line'}`}>{POSITIONS[q]} <span className="num float-right text-dim">{a[q] + 1}</span></button>)}</div>
    <Btn className="mt-3 w-full" onClick={() => setA({ ...a, [k]: frame })}>Set {POSITIONS[k].toLowerCase()} to picture {frame + 1}</Btn>
    {!fits && <p className="mt-2 text-sm text-coral">The order must be address, top, impact, finish.</p>}
    <div className="mt-3 flex gap-2"><Btn look="quiet" onClick={onCancel}>Cancel</Btn><Btn look="main" className="flex-1" disabled={!fits} onClick={() => onDone(a)}>Score it again</Btn></div></section>
}

export function ReportScreen({ id }: { id: string }) {
  const st = useStore(), s = st.swings.find(x => x.id === id), [err, setErr] = useState(''), [frame, setFrame] = useState(-1), [hot, setHot] = useState<number[] | null>(null), [adjust, setAdjust] = useState(false), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false)
  const top = useRef<HTMLDivElement>(null), review = st.reviews.find(r => r.analysis_id === id)
  const load = () => { if (s && !s.frames.length) open(s).catch(e => setErr(say(e))) }
  useEffect(() => { setErr(''); load() }, [id, !s])   // eslint-disable-line
  const faults = useMemo(() => s ? edited(s, review) : [], [s, review])
  const prev = s && before(s, st.swings)
  if (!s) return <><Head title="Swing not found" back="#/" /><Note>{st.ready ? 'This swing is not on this phone.' : 'Opening...'}</Note></>
  const others = st.recent?.id === id && st.recent.found.length > 1 ? st.recent : null
  const r = s.report, i = frame < 0 ? s.pos[faults[0]?.at ?? 'top'] : frame, show = (f = faults[0]) => { setHot(HOT[f.seen[0].key] ?? []); setFrame(s.pos[f.at]); top.current?.scrollIntoView({ behavior: 'smooth' }) }
  const move = (n: number) => { setFrame(n); if (hot?.length !== 0) setHot([]) }, ring = hot ?? (faults[0] ? HOT[faults[0].seen[0].key] ?? NONE : NONE)
  const redo = (a: Anchors) => { const { pos, report } = buildReport(s.frames, a, s.view, s.club, r.player, s.heard); void change({ ...s, anchors: a, pos, report }); setAdjust(false); toast('Scored again with your positions.') }
  const share = async () => { setBusy(true); try { await shareCard(s, faults[0]) } catch (e) { toast(say(e)) } setBusy(false) }
  const del = async () => { try { await remove(s); location.hash = '#/'; toast('Swing deleted.') } catch (e) { toast(say(e)) } }
  return <>
    <Head title={CLUBS[s.club]} sub={<>{VIEWS[s.view]}, {when(s.at, true)}</>} back="#/">{s.demo && <Sample />}</Head>
    <Big report={r} delta={prev && r.score !== null ? r.score - prev.report.score! : null} />
    {faults[0] && <p className="mb-3"><span className="text-silver">Fix first:</span> <b className="font-semibold">{FAULTS[faults[0].id].name}</b></p>}
    <div ref={top} className="scroll-mt-2">
      {s.frames.length ? <><SwingPlayer swing={s} frame={i} onFrame={move} hot={ring} coach={review?.drawings} draw={s.drawings ?? []} onDraw={d => void change({ ...s, drawings: d })} /><Moments swing={s} frame={i} onFrame={move} /></>
        : <div className="grid h-60 place-items-center rounded-xl bg-panel px-6 text-center text-silver">{err ? <div><p>{err}</p><Btn className="mt-3" onClick={() => { setErr(''); load() }}>Try again</Btn></div> : 'Getting the pictures...'}</div>}
    </div>
    {adjust && <Adjust s={s} frame={i} onFrame={move} onCancel={() => setAdjust(false)} onDone={redo} />}
    {others && <section className="mt-4 rounded-2xl bg-panel p-4"><h2 className="text-lg">{others.found.length} swings in this video</h2><p className="mt-1 text-sm text-silver">I checked number {others.picked + 1}. Is that the one with the ball? If not, choose another. It takes the place of this one.</p>
      <div className="mt-3 flex flex-wrap gap-2">{others.found.map((f, n) => <Btn key={n} aria-pressed={n === others.picked} disabled={n === others.picked} onClick={() => set({ job: { ...others.job, again: { found: others.found, pick: n }, replaces: s.id } })}>{n + 1}, at {Math.round(f.low)}s</Btn>)}</div></section>}
    {r.quality.notes.map(n => <div key={n} className="mt-2"><Note tone="amber">{n}</Note></div>)}
    {review && <section className="mt-5 rounded-2xl border border-lime/50 p-4"><h2 className="text-lg">{review.coach_name || 'Your coach'} looked at this swing</h2><p className="mt-1 whitespace-pre-line">{review.comment || (review.verdict === 'agree' ? 'Your coach agrees with this analysis.' : 'Your coach changed the advice below.')}</p>{!!review.drawings.length && <button type="button" className="mt-2 min-h-11 text-lime underline underline-offset-4" onClick={() => { setFrame(review.drawings[0].frame); top.current?.scrollIntoView({ behavior: 'smooth' }) }}>See the drawing</button>}</section>}

    <section className="mt-8">{faults.length ? <><p className="font-semibold text-lime">Fix this first</p><h2 className="mb-2 text-3xl">{FAULTS[faults[0].id].name}</h2><FaultBody f={faults[0]} report={r} advice={review?.advice[faults[0].id]} onShow={s.frames.length ? () => show() : undefined} /></>
      : <><h2 className="text-2xl">No clear fault from this angle</h2><p className="mt-2 text-silver">{r.score === null ? 'Too little was visible to be fair. Film again with your whole body in the picture.' : `Every clear reading was inside its guide range or close to it. ${r.view === 'face' ? 'Film down the line' : 'Film face-on'} next to check the other half of your swing.`}</p></>}</section>
    {faults.length > 1 && <section className="mt-8"><h2 className="text-lg">Also possible</h2><p className="mb-1 text-sm text-silver">Leave these until the first one is better.</p>{faults.slice(1).map(f => <More key={f.id} title={FAULTS[f.id].name} right={<Sure c={f.confidence} />}><FaultBody f={f} report={r} advice={review?.advice[f.id]} onShow={s.frames.length ? () => show(f) : undefined} /></More>)}</section>}

    <section className="mt-8"><h2 className="mb-1 text-lg">Your swing, part by part</h2><Phases report={r} />
      {!!r.strengths.length && <p className="border-b border-line py-4 text-silver"><b className="font-semibold text-ink">Already good:</b> {r.strengths.map(k => MEASURES[k].label.toLowerCase()).join(', ')}.</p>}
      <HowScored /><Evidence s={s} /></section>
    {st.insight && !s.demo && s.mediaPath && <SecondLook s={s} />}

    <section className="mt-6 grid grid-cols-2 gap-2">
      <Btn onClick={share} disabled={busy || !s.frames.length}><Share2 size={18} />Share</Btn>
      <Btn onClick={() => { location.hash = `#/compare/${s.id}` }} disabled={st.swings.length < 2}><GitCompareArrows size={18} />Compare</Btn>
      <a className="col-span-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-lime px-5 font-semibold text-black" target="_blank" rel="noreferrer" href={`https://wa.me/60198728829?text=${encodeURIComponent(`Hi Coach Iqbal, I checked my ${CLUBS[s.club].toLowerCase()} swing with your AI coach.${r.score !== null ? ` Score ${r.score}.` : ''}${faults[0] ? ` It says: ${FAULTS[faults[0].id].name.toLowerCase()}.` : ''} Can you have a look?`)}`}><MessageCircle size={18} />Ask Coach Iqbal</a>
      {s.mediaPath && !!st.coaches.some(c => c.status === 'approved') && !s.asked && !review && <Btn className="col-span-2" onClick={() => { void change({ ...s, shared: true, asked: Date.now() }); toast('Sent to your coach for review.') }}>Ask for a review in the app</Btn>}
    </section>
    {s.asked && !review && <p className="mt-3 text-center text-sm text-silver">Waiting for your coach's review.</p>}
    {sb && st.session && !s.demo && s.mediaPath && <Switch on={s.shared} onChange={v => void change({ ...s, shared: v })}>My coach can see this swing</Switch>}
    <div className="mt-2 flex flex-wrap justify-center gap-x-2"><Btn look="quiet" disabled={!s.frames.length} onClick={() => { setAdjust(true); top.current?.scrollIntoView({ behavior: 'smooth' }) }}><Move size={18} />Fix positions</Btn><Btn look="quiet" onClick={() => setAsk(true)}><Trash2 size={18} />Delete</Btn></div>
    {ask && <Sheet title="Delete this swing?" onClose={() => setAsk(false)}><p className="text-silver">It goes from this phone{s.mediaPath && !s.demo ? ', from the cloud and from your coach\'s list' : ''}. This can't be undone.</p><Btn look="danger" className="mt-4 w-full" onClick={del}>Delete swing</Btn></Sheet>}
  </>
}
