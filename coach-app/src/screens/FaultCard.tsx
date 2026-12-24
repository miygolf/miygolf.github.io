import { ChevronRight, Crosshair } from 'lucide-react'
import { DRILLS } from '../analysis/drills.ts'
import { FAULTS } from '../analysis/faults.ts'
import { POSITIONS } from '../analysis/measures.ts'
import type { Fault, Report } from '../analysis/types.ts'
import { PAIRS } from '../figure/scenes.ts'
import { seen } from '../lib/words.ts'
import { Btn, Sure } from '../ui/bits.tsx'
import { Figure } from '../ui/Figure.tsx'

export function WrongRight({ id }: { id: string }) {
  const p = PAIRS[id]; if (!p) return null
  return <figure><div className="grid grid-cols-2 gap-2">{([['wrong', 'Wrong', '#ff7a5f'], ['right', 'Right', '#c6f135']] as const).map(([k, t, col]) => <div key={k} className="overflow-hidden rounded-xl bg-panel">
    <Figure scene={p[k]} label={`${t}: ${FAULTS[id].name}, illustration`} className="aspect-[4/5] w-full" /><p className="flex items-center gap-2 px-3 pb-2.5 text-sm font-semibold"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden stroke={col} strokeWidth="2.5" strokeLinecap="round" fill="none"><path d={k === 'wrong' ? 'M3 3l8 8M11 3l-8 8' : 'M2 7.5l3.5 3.5L12 3.5'} /></svg>{t}</p></div>)}</div>
    <figcaption className="mt-1.5 text-sm text-dim">Illustration, exaggerated to show the difference. This is not your swing.</figcaption></figure>
}
export function FaultBody({ f, report, advice, onShow, coach }: { coach?: boolean; f: Fault; report: Report; advice?: string; onShow?: () => void }) {
  const d = FAULTS[f.id], drill = DRILLS[d.drill], H = ({ children }: { children: string }) => <h3 className="mt-5 mb-1 font-semibold">{children}</h3>
  return <div>
    <p className="text-lg leading-snug">{d.what}</p>
    {advice && <div className="mt-4 rounded-xl bg-raised px-4 py-3"><p className="text-sm font-semibold text-lime">From your coach</p><p className="mt-0.5 whitespace-pre-line">{advice}</p></div>}
    <H>What I saw</H>
    <ul className="space-y-1.5 text-[.95rem] text-silver">{f.seen.map(s => { const m = report.measures.find(x => x.key === s.key); return m && <li key={s.key}>{seen(m)}</li> })}</ul>
    <p className="mt-2 flex items-center gap-2 text-sm text-silver">{POSITIONS[f.at]}. Confidence <Sure c={f.confidence} /></p>
    {onShow && <Btn className="mt-3" onClick={onShow}><Crosshair size={18} />Show me on my video</Btn>}
    <H>Why it might happen</H><p className="text-silver">{d.why.join('. ')}.</p>
    <H>What it does to the ball</H><p className="text-silver">{d.effect}{f.fitsMiss && ' That fits the miss you told me about.'}</p>
    <H>What to do</H><p>{d.fix}</p><p className="mt-1 text-silver">Feel: {d.feel}</p>
    <div className="mt-5"><WrongRight id={f.id} /></div>
    {!coach && <a href={`#/drill/${d.drill}`} className="mt-4 flex min-h-16 items-center gap-3 rounded-xl bg-raised px-4 transition-colors hover:bg-line"><span className="min-w-0 flex-1"><span className="block text-sm text-silver">Your drill</span><span className="block text-lg font-semibold">{drill.name}</span></span><ChevronRight className="text-silver" /></a>}
  </div>
}
