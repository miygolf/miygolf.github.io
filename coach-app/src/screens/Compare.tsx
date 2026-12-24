import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { CLUBS, MEASURES, PHASES, POSITIONS, VIEWS } from '../analysis/measures.ts'
import type { PosKey } from '../analysis/types.ts'
import { say } from '../lib/cloud.ts'
import type { Saved } from '../lib/db.ts'
import { open, useStore } from '../lib/store.ts'
import { short } from '../lib/words.ts'
import { cx, Head, Note, when } from '../ui/bits.tsx'
import { SwingPlayer, type Layers } from '../ui/SwingPlayer.tsx'

const KEYS = Object.keys(POSITIONS) as PosKey[]
const frameAt = (s: Saved, u: number) => { const i = Math.min(Math.floor(u), KEYS.length - 2), a = s.pos[KEYS[i]], b = s.pos[KEYS[i + 1]]; return Math.round(a + (b - a) * (u - i)) }
const LAYERS: Layers = { body: true, guides: false, path: false }
/** Two swings moved together: the same moment on both sides, whatever their speed. */
export function Compare({ list, a, b, onPick, load }: { list: Saved[]; a?: string; b?: string; onPick: (a: string, b: string) => void; load: (s: Saved) => Promise<Saved> }) {
  const A = list.find(s => s.id === a) ?? list[0], B = list.find(s => s.id === b) ?? list.find(s => s.id !== A?.id && s.view === A?.view && s.club === A?.club) ?? list.find(s => s.id !== A?.id && s.view === A?.view) ?? list.find(s => s.id !== A?.id)
  const [u, setU] = useState(3), [play, setPlay] = useState(false), [err, setErr] = useState(''), ur = useRef(u); ur.current = u
  useEffect(() => { setErr(''); for (const s of [A, B]) if (s && !s.frames.length) load(s).catch(e => setErr(say(e))) }, [A?.id, B?.id])   // eslint-disable-line
  useEffect(() => { if (!play) return; let id = 0, last = performance.now(); const t = (n: number) => { const v = ur.current; setU(v >= 8 ? 0 : Math.min(8, v + (n - last) / 700 * (v > 3 && v < 7 ? 1.3 : 1))); last = n; id = requestAnimationFrame(t) }; id = requestAnimationFrame(t); return () => cancelAnimationFrame(id) }, [play])
  if (!A || !B) return <Note>You need two swings to compare.</Note>
  const Side = ({ s, other, pick }: { s: Saved; other: Saved; pick: (id: string) => void }) => <select aria-label="Choose a swing" value={s.id} onChange={e => pick(e.target.value)} className="mb-2 min-h-11 w-full truncate rounded-lg border border-line bg-panel px-2 text-sm">{list.filter(x => x.id !== other.id).map(x => <option key={x.id} value={x.id}>{when(x.at)}, {CLUBS[x.club]}, {x.view === 'face' ? 'face-on' : 'line'}, {x.report.score ?? '–'}</option>)}</select>
  const Pic = ({ s }: { s: Saved }) => s.frames.length ? <SwingPlayer small swing={s} frame={frameAt(s, u)} onFrame={() => undefined} layers={LAYERS} /> : <div className="grid aspect-[3/4] place-items-center rounded-xl bg-panel text-sm text-dim">{err || 'Loading...'}</div>
  const same = A.view === B.view, now = KEYS[Math.round(u)], older = A.at < B.at ? A : B, newer = older === A ? B : A
  const rows = Object.keys(MEASURES).flatMap(k => { const x = A.report.measures.find(m => m.key === k), y = B.report.measures.find(m => m.key === k); return x && y ? [{ k, x, y, d: Math.abs(x.score - y.score) }] : [] }).sort((p, q) => q.d - p.d).slice(0, 8)
  return <><div className="grid grid-cols-2 gap-2">{([[A, B, (id: string) => onPick(id, B.id)], [B, A, (id: string) => onPick(A.id, id)]] as const).map(([s, o, p], i) => <div key={i} className="min-w-0">{Side({ s, other: o, pick: p })}{Pic({ s })}</div>)}</div>
    <div className="mt-2 flex items-center gap-3"><button type="button" aria-label={play ? 'Pause' : 'Play both'} onClick={() => setPlay(!play)} className="grid size-12 shrink-0 place-items-center rounded-full bg-ink text-black">{play ? <Pause fill="currentColor" /> : <Play fill="currentColor" className="ml-0.5" />}</button><input type="range" aria-label="Move both swings" min={0} max={8} step={0.05} value={u} onChange={e => { setPlay(false); setU(+e.target.value) }} className="h-11 w-full accent-lime" /></div>
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-1 [scrollbar-width:none]">{KEYS.map((k, i) => <button key={k} type="button" aria-pressed={now === k} onClick={() => { setPlay(false); setU(i) }} className={cx('min-h-11 shrink-0 rounded-full border px-3.5 text-sm', now === k ? 'border-lime bg-lime text-black' : 'border-line text-silver')}>{POSITIONS[k]}</button>)}</div>
    {!same && <div className="mt-3"><Note tone="amber">These were filmed from different angles, so only a few readings can be compared.</Note></div>}
    <table className="mt-5 w-full"><caption className="sr-only">Scores of both swings</caption><thead><tr className="text-sm text-silver"><th className="py-2 text-left font-medium">Score</th><th className="num w-16 text-right font-medium">{A === newer ? 'Newer' : 'Older'}</th><th className="num w-16 text-right font-medium">{B === newer ? 'Newer' : 'Older'}</th></tr></thead><tbody>
      {[{ t: 'Overall', x: A.report.score, y: B.report.score, big: true }, ...A.report.phases.map(p => ({ t: PHASES[p.key], x: p.score, y: B.report.phases.find(q => q.key === p.key)?.score ?? null, big: false }))].map(r => <tr key={r.t} className="border-t border-line"><td className={cx('py-2.5', r.big && 'font-semibold')}>{r.t}</td>{[r.x, r.y].map((v, i) => { const o = i ? r.x : r.y; return <td key={i} className={cx('num text-right', r.big ? 'text-3xl font-bold' : 'text-lg', v !== null && o !== null && v > o ? 'font-bold text-ink' : 'text-silver')}>{v ?? '–'}</td> })}</tr>)}</tbody></table>
    {!!rows.length && <><h2 className="mt-7 text-lg">Biggest changes</h2><table className="w-full"><tbody>{rows.map(r => <tr key={r.k} className="border-b border-line"><td className="py-2.5 text-[.95rem]">{MEASURES[r.k].label}</td>{[r.x, r.y].map((m, i) => <td key={i} className="num w-20 text-right text-[.95rem]"><span className={cx('mr-1.5 inline-block size-2 rounded-full', m.side ? 'bg-amber' : 'bg-lime')} aria-label={m.side ? 'outside the guide' : 'inside the guide'} />{short(r.k, m.value)}</td>)}</tr>)}</tbody></table><p className="mt-2 text-sm text-dim">Green is inside the guide range, amber is outside. {VIEWS[A.view]} videos from the same spot compare best.</p></>}</>
}
export function CompareScreen({ a, b }: { a?: string; b?: string }) {
  const st = useStore()
  return <><Head title="Compare" back={a ? `#/swing/${a}` : '#/'} /><Compare list={st.swings} a={a} b={b} load={open} onPick={(x, y) => { history.replaceState(null, '', `#/compare/${x}/${y}`); dispatchEvent(new HashChangeEvent('hashchange')) }} /></>
}
