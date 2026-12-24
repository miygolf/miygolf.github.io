import { useState } from 'react'
import { MEASURES, PHASES, VIEWS } from '../analysis/measures.ts'
import { scoreWord } from '../analysis/score.ts'
import type { Measured, Report } from '../analysis/types.ts'
import { fmt, guide, short } from '../lib/words.ts'
import type { Saved } from '../lib/db.ts'
import { cx, More, Sure, when } from './bits.tsx'

export function Big({ report, delta }: { report: Report; delta?: number | null }) {
  const s = report.score
  if (s === null) return <div className="py-4"><p className="text-2xl font-bold">No overall score</p><p className="mt-1 text-silver">Too much of the swing was hidden or blurred to score it fairly. The parts I could see are below. For a full score, film again in good light with your whole body in the picture.</p></div>
  return <div className="flex items-end gap-4 pt-1 pb-3">
    <p className="num wide text-[5.6rem] leading-[.78] font-bold" aria-label={`Score ${s} out of 100`}>{s}</p>
    <div className="pb-0.5"><p className="text-lg font-semibold">{scoreWord(s)}</p>{delta != null && <p className={cx('num text-sm font-semibold', delta > 0 ? 'text-lime' : 'text-silver')}>{delta > 0 ? '+' : ''}{delta} since last time</p>}<p className="mt-1 flex items-center gap-2 text-sm text-silver">Confidence <Sure c={report.confidence} /></p></div>
  </div>
}
/** Where the reading sits on its guide range. */
function Range({ m }: { m: Measured }) {
  const d = MEASURES[m.key], [a, b, c, e] = m.range, lo0 = b < -900 ? Math.min(d.best ?? 0, m.value) - (c - (d.best ?? 0)) * 0.4 : a - (b - a) * 0.6, hi0 = c > 900 ? Math.max(d.best ?? 0, m.value) + (( d.best ?? 0) - b) * 0.5 : e + (e - c) * 0.6
  const lo = Math.min(lo0, m.value), hi = Math.max(hi0, m.value), at = (v: number) => 100 * (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)
  return <div aria-hidden className="relative mt-2 h-2 rounded-full bg-raised"><i className="absolute inset-y-0 rounded-full bg-silver/45" style={{ left: `${at(b)}%`, right: `${100 - at(c)}%` }} /><i className={cx('absolute top-1/2 size-3.5 -translate-1/2 rounded-full border-2 border-bg', m.side ? 'bg-amber' : 'bg-lime')} style={{ left: `${at(m.value)}%` }} /></div>
}
export function Phases({ report }: { report: Report }) {
  const [open, setOpen] = useState<string | null>(null), low = Math.min(...report.phases.map(p => p.score ?? 101))
  return <ul>{report.phases.map(p => {
    const ms = report.measures.filter(m => p.from.includes(m.key)), on = open === p.key
    return <li key={p.key} className="border-b border-line">
      <button type="button" aria-expanded={on} disabled={p.score === null} onClick={() => setOpen(on ? null : p.key)} className="grid min-h-13 w-full grid-cols-[7.2rem_1fr_2.4rem_1.2rem] items-center gap-3 text-left disabled:opacity-100">
        <span className="font-medium">{PHASES[p.key]}</span>
        {p.score === null ? <span className="col-span-3 text-sm text-dim">Not clear enough to score</span> : <>
          <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-raised"><i className={cx('block h-full rounded-full', p.score === low && p.score < 82 ? 'bg-amber' : 'bg-lime')} style={{ width: `${p.score}%` }} /></span>
          <span className="num text-right text-xl font-bold">{p.score}</span><Sure c={p.confidence} word={false} /></>}
      </button>
      {on && <div className="rise space-y-4 pb-5">{ms.map(m => { const d = MEASURES[m.key]; return <div key={m.key}>
        <div className="flex items-baseline justify-between gap-3"><span className="text-[.95rem]">{d.label}</span><span className="num text-lg font-semibold">{short(m.key, m.value)}</span></div>
        <Range m={m} /><p className="mt-1.5 text-sm text-silver">{fmt(m.key, m.value)}. Guide {guide(m)}. {d.kind === 'observed' ? 'Seen directly' : 'Estimated from body points'}. Scores {m.score}.</p></div> })}</div>}
    </li>
  })}</ul>
}
export const HowScored = () => <More title="How the score works"><div className="space-y-3 text-[.95rem] text-silver">
  <p>The score is for how your body moves. It does not see the club or the ball flight.</p>
  <p>Every number comes from your body points in the video. The same swing always gets the same score.</p>
  <p>Each reading has a guide range. The middle scores 100, the edge scores 82, and the point where it usually starts to cost you scores 55. Newer golfers and stiffer bodies get wider ranges.</p>
  <p>The weakest reading counts extra in each part, and the weakest part counts extra overall. A part with no clear reading gets no score.</p>
  <p>Confidence shows how clearly the body was seen and how many pictures there were in the downswing. Slow motion raises it.</p></div></More>

/** One line: score over time. Tap or hover a point for the swing. */
export function Trend({ swings, onOpen }: { swings: Saved[]; onOpen: (id: string) => void }) {
  const all = swings.filter(x => x.report.score !== null), has = (['face', 'line'] as const).filter(v => all.filter(x => x.view === v).length > 1), [view, setView] = useState(has.find(v => v === all[0]?.view) ?? has[0])
  const s = all.filter(x => x.view === view).slice(0, 12).reverse(), [pick, setPick] = useState(99), [table, setTable] = useState(false)
  if (s.length < 2) return null
  const W = 340, H = 132, l = 26, r = 14, top = 12, bot = 14, v = s.map(x => x.report.score!), lo = Math.max(0, Math.floor((Math.min(...v) - 6) / 10) * 10), hi = Math.min(100, Math.ceil((Math.max(...v) + 4) / 10) * 10)
  const X = (i: number) => l + (W - l - r) * i / (s.length - 1), Y = (n: number) => top + (H - top - bot) * (hi - n) / (hi - lo), i = Math.min(pick, s.length - 1), c = s[i], ticks = [lo, Math.round((lo + hi) / 2), hi]
  return <figure>
    <figcaption className="flex items-center justify-between"><span className="font-semibold">Score by swing</span><button type="button" onClick={() => setTable(!table)} className="min-h-11 text-sm text-silver underline underline-offset-4">{table ? 'Show chart' : 'Show as list'}</button></figcaption>
    {has.length > 1 && <div className="mb-3 flex gap-2" role="group" aria-label="Camera angle">{has.map(v => <button key={v} type="button" aria-pressed={v === view} onClick={() => { setView(v); setPick(99) }} className={cx('min-h-11 rounded-full border px-4 text-sm font-medium', v === view ? 'border-ink text-ink' : 'border-line text-silver')}>{VIEWS[v]}</button>)}</div>}
    {table ? <table className="w-full text-left text-[.95rem]"><tbody>{[...s].reverse().map(x => <tr key={x.id} className="border-b border-line"><td className="py-2.5"><a href={`#/swing/${x.id}`} className="underline-offset-4 hover:underline">{when(x.at)}</a></td><td className="text-silver capitalize">{x.club}</td><td className="num text-right font-semibold">{x.report.score}</td></tr>)}</tbody></table> : <>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={`Scores: ${v.join(', ')}`} onPointerMove={e => near(e, s.length, l, r, W, setPick)} onPointerDown={e => near(e, s.length, l, r, W, setPick)}>
        {ticks.map(t => <g key={t}><line x1={l} x2={W - r} y1={Y(t)} y2={Y(t)} stroke="#2b2f33" /><text x={l - 7} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="#8a929a">{t}</text></g>)}
        <line x1={X(i)} x2={X(i)} y1={top} y2={H - bot} stroke="#454c53" />
        <polyline points={v.map((n, k) => `${X(k)},${Y(n)}`).join(' ')} fill="none" stroke="#c6f135" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {v.map((n, k) => <circle key={k} cx={X(k)} cy={Y(n)} r={k === i ? 6 : 4} fill={k === i ? '#f4f6f7' : '#c6f135'} stroke="#0a0b0c" strokeWidth="2" />)}
      </svg>
      <button type="button" onClick={() => onOpen(c.id)} className="flex min-h-11 w-full items-center gap-3 rounded-lg bg-panel px-3 text-left text-sm"><b className="num text-lg">{c.report.score}</b><span className="flex-1 text-silver"><span className="capitalize">{c.club}</span>, {when(c.at, true)}</span><span className="text-silver underline underline-offset-4">Open</span></button></>}
  </figure>
}
const near = (e: React.PointerEvent<SVGSVGElement>, n: number, l: number, r: number, W: number, set: (i: number) => void) => { const b = e.currentTarget.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W; set(Math.max(0, Math.min(n - 1, Math.round((x - l) / (W - l - r) * (n - 1))))) }
