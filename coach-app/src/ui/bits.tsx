import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, X } from 'lucide-react'
import { confWord } from '../analysis/score.ts'

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')
type B = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'main' | 'line' | 'quiet' | 'danger' }
export function Btn({ look = 'line', className, ...p }: B) {
  return <button type="button" {...p} className={cx('inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 font-semibold transition-[background-color,transform] duration-150 active:scale-[.98]',
    look === 'main' && 'bg-lime text-black hover:bg-[#d3fa52]', look === 'line' && 'border border-edge text-ink hover:bg-raised', look === 'quiet' && 'px-3 text-silver hover:text-ink', look === 'danger' && 'border border-coral/60 text-coral hover:bg-coral/10', className)} />
}
export const Icon = ({ label, on, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; on?: boolean }) =>
  <button type="button" aria-label={label} title={label} aria-pressed={on} {...p} className={cx('inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors', on ? 'bg-lime text-black' : 'text-silver hover:bg-raised hover:text-ink', className)} />

export function Head({ title, back, children, sub }: { title: ReactNode; sub?: ReactNode; back?: string | (() => void); children?: ReactNode }) {
  return <header className="flex min-h-14 items-center gap-1 pt-3 pb-3">
    {back && (typeof back === 'string' ? <a href={back} aria-label="Back" className="-ml-3 inline-flex size-11 items-center justify-center text-silver"><ChevronLeft /></a> : <Icon label="Back" onClick={back} className="-ml-3"><ChevronLeft /></Icon>)}
    <div className="min-w-0 flex-1"><h1 className="text-2xl">{title}</h1>{sub && <p className="text-sm text-silver">{sub}</p>}</div>{children}
  </header>
}
export function More({ title, children, open, right }: { title: ReactNode; children: ReactNode; open?: boolean; right?: ReactNode }) {
  return <details open={open} className="group border-b border-line">
    <summary className="flex min-h-14 items-center gap-3 py-3"><span className="min-w-0 flex-1 font-semibold">{title}</span>{right}<ChevronDown size={20} className="shrink-0 text-dim transition-transform group-open:rotate-180" /></summary>
    <div className="pb-5">{children}</div>
  </details>
}
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close() }, [])
  return <dialog ref={ref} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === ref.current) onClose() }} aria-label={title}
    className="m-0 mt-auto max-h-[90dvh] w-full max-w-none animate-[sheet_.3s_var(--ease-out)] overflow-y-auto overscroll-contain rounded-t-2xl bg-panel p-0 text-ink backdrop:bg-black/70 sm:mx-auto sm:max-w-lg">
    <div className="p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"><div className="mb-3 flex items-center justify-between"><h2 className="text-xl">{title}</h2><Icon label="Close" onClick={onClose} className="-mr-2"><X /></Icon></div>{children}</div>
  </dialog>
}
export function Pick<T extends string>({ label, value, options, onPick, cols = 2 }: { label: string; value: T | null; options: Record<T, string>; onPick: (v: T) => void; cols?: 2 | 3 | 4 }) {
  return <fieldset><legend className="mb-2 font-semibold">{label}</legend>
    <div className={cx('grid gap-2', cols === 2 && 'grid-cols-2', cols === 3 && 'grid-cols-3', cols === 4 && 'grid-cols-4')}>
      {(Object.entries(options) as [T, string][]).map(([k, t]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onPick(k)}
        className={cx('min-h-12 rounded-xl border px-2 text-[.95rem] font-medium transition-colors', value === k ? 'border-lime bg-lime text-black' : 'border-edge text-ink hover:bg-raised')}>{t}</button>)}
    </div></fieldset>
}
export const Switch = ({ on, onChange, children, disabled }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) =>
  <label className={cx('flex min-h-14 cursor-pointer items-center gap-4', disabled && 'opacity-50')}><span className="min-w-0 flex-1">{children}</span>
    <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={e => onChange(e.target.checked)} className="peer sr-only" />
    <span aria-hidden className="relative h-7 w-12 shrink-0 rounded-full bg-edge transition-colors peer-checked:bg-lime peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-lime after:absolute after:top-1 after:left-1 after:size-5 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-5 peer-checked:after:bg-black" /></label>
export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <label className="block"><span className="mb-1.5 block font-semibold">{label}</span>{children}{hint && <span className="mt-1 block text-sm text-silver">{hint}</span>}</label>

export function Sure({ c, word = true }: { c: number; word?: boolean }) {
  const w = confWord(c), n = w === 'High' ? 3 : w === 'Medium' ? 2 : 1
  return <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-silver" aria-label={`Confidence ${w}`}><span aria-hidden className="flex items-end gap-[2px]">{[1, 2, 3].map(i => <i key={i} className={cx('w-[3px] rounded-[1px]', i <= n ? 'bg-silver' : 'bg-edge')} style={{ height: 3 + i * 3 }} />)}</span>{word && w}</span>
}
export const Sample = () => <span className="rounded bg-amber px-1.5 py-0.5 text-xs font-bold text-black">SAMPLE</span>
export const when = (t: number | string, mid = false) => { const s = day(t); return mid && !/\d (?!d)/.test(s) ? s.toLowerCase() : s }
const day = (t: number | string) => { const d = new Date(t), n = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n > 0 && n < 7 ? `${n} days ago` : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) }
export const Note = ({ children, tone }: { children: ReactNode; tone?: 'amber' }) => <p className={cx('rounded-xl px-4 py-3 text-[.95rem]', tone === 'amber' ? 'bg-amber/12 text-[#ffd694]' : 'bg-panel text-silver')}>{children}</p>
