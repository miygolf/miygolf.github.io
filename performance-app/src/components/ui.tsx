import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
export { cx }

export function Card({ children, className, as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'li' }) {
  return <As className={cx('rounded-2xl border border-white/[0.07] bg-ink-900 p-4', className)}>{children}</As>
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-gradient-to-b from-white to-silver-300 text-ink-950 shadow-[0_1px_0_rgba(255,255,255,.6)_inset,0_8px_24px_-8px_rgba(255,255,255,.35)] active:from-silver-200 active:to-silver-400',
  secondary: 'bg-ink-800 text-silver-100 border border-white/10 active:bg-ink-700',
  ghost: 'text-silver-200 active:bg-white/5',
  danger: 'bg-ink-800 text-bad border border-bad/30 active:bg-bad/10',
}
const base = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 h-12 text-[15px] font-semibold transition disabled:opacity-40 disabled:pointer-events-none'

export function Button({ variant = 'secondary', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" {...p} className={cx(base, variants[variant], className)} />
}

export function ButtonLink({ variant = 'secondary', className, ...p }: LinkProps & { variant?: Variant }) {
  return <Link {...p} className={cx(base, variants[variant], className)} />
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-7 flex items-end justify-between">
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-silver-400">{children}</h2>
      {action}
    </div>
  )
}

export function StatTile({ label, value, unit, hint }: { label: string; value: string; unit?: string; hint?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-ink-900 px-4 py-3.5">
      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-silver-400">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="tabular text-[28px] font-semibold leading-none tracking-tight text-white">{value}</span>
        {unit && <span className="text-sm text-silver-400">{unit}</span>}
      </div>
      {hint && <div className="mt-1.5 text-xs text-silver-500">{hint}</div>}
    </div>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' }) {
  const t = { neutral: 'bg-white/[0.08] text-silver-200', good: 'bg-good/15 text-good', warn: 'bg-warn/15 text-warn' }[tone]
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold', t)}>{children}</span>
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-white/10 px-6 py-8 text-center">
      <div className="mb-3 grid size-12 place-items-center rounded-full bg-white/[0.05] text-silver-300">{icon}</div>
      <p className="font-semibold text-white">{title}</p>
      <p className="mt-1 max-w-xs text-sm text-silver-400">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function PageHeader({ title, subtitle, back, action }: { title: string; subtitle?: string; back?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-5 flex items-start justify-between gap-3">
      <div className="min-w-0">
        {back}
        <h1 className="text-silver text-[28px] font-bold leading-tight tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-silver-400">{subtitle}</p>}
      </div>
      {action}
    </header>
  )
}

/** A labelled form field. Use `group` for button groups (a <label> may only wrap one control). */
export function Field({ label, hint, children, group }: { label: string; hint?: string; children: ReactNode; group?: boolean }) {
  const Tag = group ? 'div' : 'label'
  return (
    <Tag className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-[0.12em] text-silver-400">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-silver-500">{hint}</span>}
    </Tag>
  )
}

export const inputCls =
  'w-full h-12 rounded-xl border border-white/10 bg-ink-850 px-3.5 text-white placeholder:text-silver-500 focus:border-silver-300 focus:outline-none'

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl border border-white/10 bg-ink-850 p-1">
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('h-10 rounded-lg text-sm font-semibold transition', value === o.value ? 'bg-silver-100 text-ink-950' : 'text-silver-300 active:bg-white/5')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-10 text-sm text-silver-400">
      <span className="size-5 animate-spin rounded-full border-2 border-silver-500 border-t-white" />
      {label}…
    </div>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success'; children: ReactNode }) {
  const t = { info: 'border-white/10 bg-white/[0.04] text-silver-200', error: 'border-bad/30 bg-bad/10 text-bad', success: 'border-good/30 bg-good/10 text-good' }[tone]
  return <div role={tone === 'error' ? 'alert' : 'status'} className={cx('rounded-xl border px-3.5 py-3 text-sm', t)}>{children}</div>
}

/** A small count of new coaching items. */
export function NewBadge({ count, className }: { count: number; className?: string }) {
  if (!count) return null
  return (
    <span className={cx('inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-white px-1 text-[11px] font-bold leading-none text-ink-950', className)} aria-label={`${count} new`}>
      {count > 9 ? '9+' : count}
    </span>
  )
}
