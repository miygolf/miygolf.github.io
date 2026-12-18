import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  CalendarClock, Check, ClipboardCheck, ClipboardList, Dumbbell, ExternalLink, Flag, GraduationCap, MessageSquare, Package, Pencil, Play, Plus, Star, Trash2, TrendingUp, Upload, Video, X,
} from 'lucide-react'
import {
  isMedia, today, type Assessment, type AssessmentDraft, type CoachApi, type CoachNote, type CoachPackage, type Drill, type DrillDraft, type LogDraft, type NoteDraft, type PackageDraft, type PracticeLog,
} from '../../lib/coach'
import {
  activePackage, addMonths, assessmentPair, avgScore, catName, DRILL_CATS, DRILL_PRESETS, drillStats, lessonsOnly, longDate, PACKAGE_PRESETS, packageState, pct, shortDay, SKILL_TAGS, SKILLS, type TimelineItem, type WeekRow,
} from '../../lib/programme'
import { Badge, Button, Card, cx, Field, inputCls, Notice, Segmented } from '../ui'

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const area = `${inputCls} h-auto min-h-20 py-3`

/** Runs a save, shows its error, and keeps the button busy meanwhile. */
function useSave() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setErr(null)
    try {
      await fn()
    } catch (e) {
      setErr(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, err, run, setErr }
}

function FormButtons({ busy, disabled, onCancel, label = 'Save' }: { busy: boolean; disabled?: boolean; onCancel: () => void; label?: string }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button onClick={onCancel}>Cancel</Button>
      <Button type="submit" variant="primary" disabled={busy || disabled}>
        {busy ? 'Saving…' : label}
      </Button>
    </div>
  )
}

const IconBtn = ({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) => (
  <button type="button" className={cx('grid size-9 place-items-center rounded-lg', danger ? 'text-bad active:bg-bad/10' : 'text-silver-300 active:bg-white/5')} onClick={onClick} aria-label={label}>
    {children}
  </button>
)

/* ------------------------------- tabs ------------------------------- */

/** Tabs kept in the address (?tab=…), so Back and notifications land on the right one. */
export function useTab<T extends string>(tabs: readonly T[], fallback: T): [T, (t: T) => void] {
  const [params, setParams] = useSearchParams()
  const t = params.get('tab') as T | null
  const tab = t && tabs.includes(t) ? t : fallback
  const set = (next: T) => {
    const p = new URLSearchParams(params)
    if (next === fallback) p.delete('tab')
    else p.set('tab', next)
    setParams(p, { replace: true })
    window.scrollTo({ top: 0 })
  }
  return [tab, set]
}

export function Tabs<T extends string>({ value, tabs, onChange, counts }: { value: T; tabs: { id: T; label: string }[]; onChange: (t: T) => void; counts?: Partial<Record<T, number>> }) {
  return (
    <div className="no-print sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-4 mb-4 bg-ink-950/95 px-4 py-2 backdrop-blur" role="tablist">
      <div className="flex gap-0.5 overflow-x-auto rounded-xl border border-white/10 bg-ink-850 p-1 [scrollbar-width:none]">
        {tabs.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={value === t.id}
            onClick={() => onChange(t.id)}
            className={cx('flex h-9 shrink-0 grow items-center justify-center gap-1 rounded-lg px-2.5 text-[13px] font-semibold transition', value === t.id ? 'bg-silver-100 text-ink-950' : 'text-silver-300 active:bg-white/5')}
          >
            {t.label}
            {!!counts?.[t.id] && <span className={cx('rounded-full px-1.5 text-[11px] leading-[18px]', value === t.id ? 'bg-ink-950 text-white' : 'bg-white text-ink-950')}>{counts[t.id]}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------ small ------------------------------ */

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-ink-900 px-3.5 py-3">
      <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-silver-400">{label}</div>
      <div className="tabular mt-1 text-2xl font-semibold leading-tight text-white">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-silver-500">{hint}</div>}
    </div>
  )
}

export function Stars({ value, onChange, label = 'Self-assessment' }: { value: number | null; onChange?: (v: number | null) => void; label?: string }) {
  const words = ['', 'Poor', 'Below par', 'OK', 'Good', 'Great']
  return (
    <span className="inline-flex items-center gap-0.5" role={onChange ? 'radiogroup' : 'img'} aria-label={onChange ? label : `${label}: ${value ?? 0} of 5`}>
      {[1, 2, 3, 4, 5].map(n => {
        const on = (value ?? 0) >= n
        const star = <Star className={cx('size-5', on ? 'fill-white text-white' : 'text-silver-600')} aria-hidden />
        return onChange ? (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} – ${words[n]}`} className="grid size-10 place-items-center" onClick={() => onChange(value === n ? null : n)}>
            {star}
          </button>
        ) : (
          <span key={n}>{star}</span>
        )
      })}
      {onChange && value ? <span className="ml-1 text-xs text-silver-400">{words[value]}</span> : null}
    </span>
  )
}

/** Sessions this week against the weekly target, as dots. */
export function WeekDots({ done, target }: { done: number; target: number }) {
  const n = Math.min(target, 7)
  return (
    <span className="inline-flex items-center gap-2" aria-label={`${done} of ${target} sessions this week`}>
      <span className="inline-flex gap-1" aria-hidden>
        {Array.from({ length: n }, (_, i) => (
          <span key={i} className={cx('size-2.5 rounded-full', i < done ? 'bg-white' : 'border border-silver-500')} />
        ))}
      </span>
      <span className="tabular text-xs text-silver-300">
        {done}/{target} this week
      </span>
    </span>
  )
}

export function Progress({ value, max }: { value: number; max: number }) {
  return (
    <span className="block h-2 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <span className="block h-full rounded-full bg-silver-200" style={{ width: `${Math.min(100, (100 * value) / Math.max(1, max))}%` }} />
    </span>
  )
}

/** Practice sessions per week (last 8 weeks) with the weekly target as a tick. */
export function WeeklyBars({ rows }: { rows: WeekRow[] }) {
  const max = Math.max(1, ...rows.map(r => Math.max(r.sessions, r.target)))
  return (
    <div>
      <div className="flex h-24 items-end gap-1.5" role="img" aria-label={`Practice sessions per week: ${rows.map(r => `${shortDay(r.start)} ${r.sessions} of ${r.target}`).join(', ')}`}>
        {rows.map(r => (
          <div key={r.start} className="relative flex h-full flex-1 flex-col justify-end" title={`Week of ${shortDay(r.start)}: ${r.sessions} session${r.sessions === 1 ? '' : 's'}${r.target ? `, target ${r.target}` : ''}`}>
            {r.target > 0 && <span className="absolute inset-x-0 border-t border-dashed border-silver-500" style={{ bottom: `${(100 * r.target) / max}%` }} />}
            <span className={cx('block rounded-t', r.target && r.sessions >= r.target ? 'bg-white' : 'bg-silver-400')} style={{ height: `${(100 * r.sessions) / max}%`, minHeight: r.sessions ? 3 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5 text-[10px] text-silver-500">
        {rows.map((r, i) => (
          <span key={r.start} className="flex-1 text-center">
            {i === rows.length - 1 ? 'Now' : i % 2 === 1 ? '' : `${new Date(r.start + 'T12:00').getDate()}/${new Date(r.start + 'T12:00').getMonth() + 1}`}
          </span>
        ))}
      </div>
      <p className="mt-1 text-xs text-silver-500">Sessions per week. Dashed line: weekly target. White: target met.</p>
    </div>
  )
}

/* ------------------------------ video ------------------------------ */

/** Shows a video: an upload plays here, a link opens in a new tab. */
export function VideoView({ api, value, label }: { api: CoachApi; value: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!value) return null
  if (!isMedia(value))
    return (
      <a href={value} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-ink-800 px-3 text-sm font-semibold text-silver-100">
        <ExternalLink className="size-4" aria-hidden /> {label}
      </a>
    )
  const image = /\.(jpe?g|png|webp|heic|gif)$/i.test(value)
  if (url) return image ? <img src={url} alt={label} className="mt-1 max-h-80 w-full rounded-xl object-contain" /> : <video src={url} controls playsInline className="mt-1 max-h-96 w-full rounded-xl bg-black" aria-label={label} />
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        disabled={busy}
        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-ink-800 px-3 text-sm font-semibold text-silver-100 disabled:opacity-50"
        onClick={async () => {
          setBusy(true)
          setErr(null)
          try {
            setUrl(await api.mediaUrl(value))
          } catch (e) {
            setErr(errText(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        <Play className="size-4" aria-hidden /> {busy ? 'Loading…' : label}
      </button>
      {err && <span className="mt-1 text-xs text-bad">{err}</span>}
    </span>
  )
}

/** Paste a video link, or upload a video from the phone. */
export function VideoField({ api, studentId, label, value, onChange, hint }: { api: CoachApi; studentId: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const pick = async (f: File | undefined) => {
    if (!f) return
    setBusy(true)
    setErr(null)
    try {
      if (isMedia(value)) await api.removeMedia(value).catch(() => {})
      onChange(await api.uploadMedia(studentId, f))
    } catch (e) {
      setErr(errText(e))
    } finally {
      setBusy(false)
      if (file.current) file.current.value = ''
    }
  }
  return (
    <Field label={label} hint={hint ?? 'Upload from your phone (up to 50 MB), or paste a YouTube / Google Drive link.'} group>
      {isMedia(value) ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-ink-850 px-3.5 py-2.5 text-sm text-silver-200">
          <span className="inline-flex items-center gap-2">
            <Video className="size-4" aria-hidden /> Video uploaded
          </span>
          <button
            type="button"
            className="text-xs font-semibold text-bad"
            onClick={() => {
              void api.removeMedia(value).catch(() => {})
              onChange('')
            }}
          >
            Remove
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input className={inputCls} type="url" inputMode="url" placeholder="https://…" value={value} maxLength={600} onChange={e => onChange(e.target.value.trim())} aria-label={`${label} link`} />
          <Button onClick={() => file.current?.click()} disabled={busy} className="!px-3">
            <Upload className="size-4" aria-hidden /> {busy ? 'Uploading…' : 'Upload'}
          </Button>
        </div>
      )}
      <input ref={file} type="file" accept="video/*,image/*" className="hidden" onChange={e => pick(e.target.files?.[0])} aria-label={`Upload ${label}`} />
      {value && !isMedia(value) && !/^https:\/\//.test(value) && <span className="mt-1 block text-xs text-warn">Links must start with https://</span>}
      {err && <span className="mt-1 block text-xs text-bad">{err}</span>}
    </Field>
  )
}
const linkOk = (v: string) => !v || isMedia(v) || /^https:\/\/\S+$/.test(v)

/* ----------------------------- packages ----------------------------- */

export function PackageCard({ pkg, notes, onEdit, onDelete }: { pkg: CoachPackage; notes: CoachNote[]; onEdit?: () => void; onDelete?: () => void }) {
  const s = packageState(pkg, notes)
  const label = { active: 'Active', finished: 'Completed', expired: 'Expired', closed: 'Closed' }[s.state]
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Package className="size-4 shrink-0 text-silver-400" aria-hidden />
            <span className="font-semibold text-white">{pkg.name}</span>
            <Badge tone={s.state === 'active' ? 'good' : s.state === 'expired' ? 'warn' : 'neutral'}>{label}</Badge>
          </div>
          <div className="mt-0.5 text-xs text-silver-500">
            From {longDate(pkg.startDate)}
            {pkg.expiresOn ? ` · expires ${longDate(pkg.expiresOn)}` : ' · no expiry'}
          </div>
        </div>
        {(onEdit || onDelete) && (
          <div className="flex shrink-0">
            {onEdit && <IconBtn label={`Edit ${pkg.name}`} onClick={onEdit}><Pencil className="size-4" aria-hidden /></IconBtn>}
            {onDelete && <IconBtn label={`Delete ${pkg.name}`} onClick={onDelete} danger><Trash2 className="size-4" aria-hidden /></IconBtn>}
          </div>
        )}
      </div>
      <div className="mt-3 flex items-baseline justify-between text-sm">
        <span className="text-silver-300">
          <b className="tabular text-white">{s.used}</b> of {pkg.sessions} lessons done
          {s.planned ? ` · ${s.planned} booked` : ''}
        </span>
        <span className="tabular font-semibold text-white">{s.left} left</span>
      </div>
      <div className="mt-2">
        <Progress value={s.used} max={pkg.sessions} />
      </div>
      {s.warn && <p className="mt-2 text-xs font-semibold text-warn">{s.warn}</p>}
      {pkg.focus && <p className="mt-2 text-sm text-silver-200"><b className="text-white">Focus: </b>{pkg.focus}</p>}
      <CreditHistory pkg={pkg} notes={notes} />
    </Card>
  )
}

/** Every credit movement of one package, oldest first, with the balance after each. Worked out from the lessons. */
function CreditHistory({ pkg, notes }: { pkg: CoachPackage; notes: CoachNote[] }) {
  const mine = lessonsOnly(notes).filter(n => n.packageId === pkg.id).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
  if (!mine.length) return null
  let left = pkg.sessions
  const rows = mine.map(n => {
    const used = n.status === 'done'
    if (used) left -= 1
    return { id: n.id, date: n.date, label: n.status === 'done' ? 'Lesson done' : n.status === 'planned' ? 'Booked (credit reserved)' : 'Cancelled (no credit used)', delta: used ? -1 : 0, left }
  })
  return (
    <details className="mt-3 border-t border-white/[0.07] pt-3">
      <summary className="cursor-pointer list-none text-xs font-semibold text-silver-300">Credit history ({rows.length})</summary>
      <ul className="mt-2 space-y-1.5 text-xs text-silver-300">
        <li className="flex justify-between"><span>{longDate(pkg.startDate)} · Package started</span><span className="tabular text-white">+{pkg.sessions} → {pkg.sessions}</span></li>
        {rows.map(r => (
          <li key={r.id} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">{longDate(r.date)} · {r.label}</span>
            <span className="tabular shrink-0 text-white">{r.delta ? r.delta : '·'} → {r.left}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

export function PackageForm({ draft, onSave, onCancel, disabled }: { draft: PackageDraft; onSave: (p: PackageDraft) => Promise<void>; onCancel: () => void; disabled?: boolean }) {
  const [p, setP] = useState(draft)
  const { busy, err, run } = useSave()
  const preset = PACKAGE_PRESETS.find(x => x.sessions === p.sessions && x.name === p.name) ? p.name : 'custom'
  return (
    <form onSubmit={(e: FormEvent) => (e.preventDefault(), run(() => onSave(p)))} className="space-y-3">
      <Segmented
        label="Programme"
        value={preset}
        options={[...PACKAGE_PRESETS.map(x => ({ value: x.name, label: `${x.sessions} sessions` })), { value: 'custom', label: 'Custom' }]}
        onChange={v => {
          const x = PACKAGE_PRESETS.find(y => y.name === v)
          setP(x ? { ...p, name: x.name, sessions: x.sessions, expiresOn: addMonths(p.startDate, x.months) } : { ...p, name: p.name.match(/^\d+-session programme$/) ? 'Custom programme' : p.name })
        }}
      />
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Field label="Name">
          <input className={inputCls} value={p.name} maxLength={80} required onChange={e => setP({ ...p, name: e.target.value })} />
        </Field>
        <Field label="Lessons">
          <input className={inputCls} type="number" inputMode="numeric" min={1} max={200} required value={p.sessions} onChange={e => setP({ ...p, sessions: Math.max(1, Math.min(200, Number(e.target.value) || 1)) })} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts">
          <input className={inputCls} type="date" required value={p.startDate} onChange={e => setP({ ...p, startDate: e.target.value || today() })} />
        </Field>
        <Field label="Expires" hint="Leave empty for none">
          <input className={inputCls} type="date" min={p.startDate} value={p.expiresOn ?? ''} onChange={e => setP({ ...p, expiresOn: e.target.value || null })} />
        </Field>
      </div>
      <Field label="Programme focus" hint="Goals for this programme — the student sees this">
        <textarea className={area} maxLength={1000} value={p.focus} onChange={e => setP({ ...p, focus: e.target.value })} />
      </Field>
      {p.id && (
        <label className="flex items-center gap-2 text-sm text-silver-300">
          <input type="checkbox" className="size-5 accent-white" checked={p.closed} onChange={e => setP({ ...p, closed: e.target.checked })} /> Close this programme early
        </label>
      )}
      {err && <Notice tone="error">{err}</Notice>}
      <FormButtons busy={busy} disabled={disabled} onCancel={onCancel} />
    </form>
  )
}

/* ------------------------------ lessons ----------------------------- */

const Detail = ({ label, children }: { label: string; children: ReactNode }) =>
  children ? (
    <div className="mt-2.5">
      <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-silver-500">{label}</div>
      <p className="mt-0.5 whitespace-pre-line text-sm text-silver-200">{children}</p>
    </div>
  ) : null

export function LessonCard({ n, number, pkg, api, isNew, drills = [], onEdit, onDelete, onAssign }: { n: CoachNote; number?: number; pkg?: CoachPackage; api: CoachApi; isNew?: boolean; drills?: Drill[]; onEdit?: () => void; onDelete?: () => void; onAssign?: () => void }) {
  const planned = n.status === 'planned'
  const cancelled = n.status === 'cancelled'
  return (
    <Card as="li" className={cx(cancelled && 'opacity-60')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {planned ? <CalendarClock className="size-4 shrink-0 text-silver-400" aria-hidden /> : <ClipboardList className="size-4 shrink-0 text-silver-400" aria-hidden />}
            <span className="font-semibold text-white">
              {planned ? 'Upcoming' : cancelled ? 'Cancelled' : number ? `Lesson ${number}` : 'Lesson'}
              {n.title ? `: ${n.title}` : ''}
            </span>
            {isNew && <Badge>New</Badge>}
          </div>
          <div className="mt-0.5 text-xs text-silver-500">
            {longDate(n.date)}
            {n.time ? ` · ${n.time}` : ''}
            {n.durationMin ? ` · ${n.durationMin} min` : ''}
            {n.coachName ? ` · ${n.coachName}` : ''}
            {pkg ? ` · ${pkg.name}` : ''}
          </div>
        </div>
        {(onEdit || onDelete) && (
          <div className="flex shrink-0">
            {onEdit && <IconBtn label={`Edit ${n.title || 'lesson'}`} onClick={onEdit}><Pencil className="size-4" aria-hidden /></IconBtn>}
            {onDelete && <IconBtn label={`Delete ${n.title || 'lesson'}`} onClick={onDelete} danger><Trash2 className="size-4" aria-hidden /></IconBtn>}
          </div>
        )}
      </div>
      {n.skills.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {n.skills.map(s => <Badge key={s}>{s}</Badge>)}
        </div>
      )}
      {n.body && <p className="mt-2 whitespace-pre-line text-sm text-silver-200">{n.body}</p>}
      <Detail label="Coach observations">{n.observations}</Detail>
      <Detail label="Swing analysis">{n.swing}</Detail>
      <Detail label="Technical corrections">{n.corrections}</Detail>
      {(n.videoBefore || n.videoAfter) && (
        <div className="mt-3 flex flex-wrap gap-2">
          <VideoView api={api} value={n.videoBefore} label="Before video" />
          <VideoView api={api} value={n.videoAfter} label="After video" />
        </div>
      )}
      {n.objectives && (
        <p className="mt-3 rounded-lg bg-ink-850 px-3 py-2 text-sm text-silver-200">
          <b className="text-white">{planned ? 'Plan: ' : 'Next lesson: '}</b>
          {n.objectives}
        </p>
      )}
      {n.homework && (
        <p className="mt-2 rounded-lg bg-ink-850 px-3 py-2 text-sm text-silver-200">
          <b className="text-white">Practice: </b>
          {n.homework}
        </p>
      )}
      {drills.length > 0 && (
        <p className="mt-2 text-xs text-silver-400">
          <Dumbbell className="mr-1 inline size-3.5" aria-hidden />
          Drills: {drills.map(d => d.title).join(', ')}
        </p>
      )}
      {onAssign && !planned && !cancelled && (
        <Button className="mt-3 w-full !h-10 text-sm" onClick={onAssign}>
          <Plus className="size-4" aria-hidden /> Assign practice from this lesson
        </Button>
      )}
    </Card>
  )
}

function SkillPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [extra, setExtra] = useState('')
  const all = [...SKILL_TAGS, ...value.filter(v => !SKILL_TAGS.includes(v))]
  const toggle = (s: string) => onChange(value.includes(s) ? value.filter(x => x !== s) : [...value, s].slice(0, 20))
  return (
    <Field label="Skills covered" group>
      <div className="flex flex-wrap gap-1.5">
        {all.map(s => (
          <button key={s} type="button" aria-pressed={value.includes(s)} onClick={() => toggle(s)} className={cx('h-8 rounded-full border px-3 text-xs font-semibold', value.includes(s) ? 'border-white bg-white text-ink-950' : 'border-white/15 text-silver-300')}>
            {s}
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input className={`${inputCls} !h-10`} placeholder="Add another skill" value={extra} maxLength={40} onChange={e => setExtra(e.target.value)} aria-label="Add another skill" />
        <Button
          className="!h-10 !px-3"
          disabled={!extra.trim()}
          onClick={() => {
            if (!value.includes(extra.trim())) onChange([...value, extra.trim()].slice(0, 20))
            setExtra('')
          }}
        >
          Add
        </Button>
      </div>
    </Field>
  )
}

export function LessonForm({ api, draft, packages, notes, onSave, onCancel, disabled }: { api: CoachApi; draft: NoteDraft; packages: CoachPackage[]; notes: CoachNote[]; onSave: (d: NoteDraft) => Promise<void>; onCancel: () => void; disabled?: boolean }) {
  const [d, setD] = useState<NoteDraft>(() => (draft.id || draft.packageId ? draft : { ...draft, packageId: activePackage(packages, notes, draft.studentId)?.id ?? null }))
  const { busy, err, run, setErr } = useSave()
  const planned = d.status === 'planned'
  const set = <K extends keyof NoteDraft>(k: K, v: NoteDraft[K]) => setD({ ...d, [k]: v })
  const pkgs = packages.filter(p => p.studentId === d.studentId && (p.id === d.packageId || packageState(p, notes).state === 'active'))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!linkOk(d.videoBefore) || !linkOk(d.videoAfter)) return setErr('Video links must start with https://')
    if (d.status === 'done' && d.date > today()) return setErr('A finished lesson cannot be in the future. Choose “Planned” to book it.')
    void run(() => onSave(d))
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Segmented
        label="Lesson status"
        value={d.status}
        options={[{ value: 'planned', label: 'Planned' }, { value: 'done', label: 'Done' }, ...(draft.id ? [{ value: 'cancelled' as const, label: 'Cancelled' }] : [])]}
        onChange={v => setD({ ...d, status: v, date: v === 'done' && d.date > today() ? today() : d.date })}
      />
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Field label="Date">
          <input type="date" className={inputCls} value={d.date} max={d.status === 'done' ? today() : undefined} onChange={e => set('date', e.target.value || today())} required />
        </Field>
        <Field label="Time">
          <input type="time" className={inputCls} value={d.time ?? ''} onChange={e => set('time', e.target.value || null)} />
        </Field>
      </div>
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Field label="Topic">
          <input className={inputCls} value={d.title} maxLength={120} onChange={e => set('title', e.target.value)} placeholder="e.g. Wedge distances" required />
        </Field>
        <Field label="Minutes">
          <input className={inputCls} type="number" inputMode="numeric" min={5} max={600} value={d.durationMin ?? ''} onChange={e => set('durationMin', e.target.value ? Math.max(5, Math.min(600, Number(e.target.value))) : null)} />
        </Field>
      </div>
      <Field label="Counts towards" hint={pkgs.length ? undefined : 'No active programme. Add one under Programme.'}>
        <select className={inputCls} value={d.packageId ?? ''} onChange={e => set('packageId', e.target.value || null)}>
          <option value="">No programme</option>
          {pkgs.map(p => {
            const s = packageState(p, notes)
            return <option key={p.id} value={p.id}>{`${p.name} (${s.left} left)`}</option>
          })}
        </select>
      </Field>
      {!planned && (
        <>
          <SkillPicker value={d.skills} onChange={v => set('skills', v)} />
          <Field label="What we worked on">
            <textarea className={area} value={d.body} maxLength={5000} onChange={e => set('body', e.target.value)} />
          </Field>
          <Field label="Coach observations">
            <textarea className={area} value={d.observations} maxLength={3000} onChange={e => set('observations', e.target.value)} />
          </Field>
          <Field label="Swing analysis">
            <textarea className={area} value={d.swing} maxLength={3000} onChange={e => set('swing', e.target.value)} />
          </Field>
          <Field label="Technical corrections">
            <textarea className={area} value={d.corrections} maxLength={3000} onChange={e => set('corrections', e.target.value)} />
          </Field>
          <VideoField api={api} studentId={d.studentId} label="Before video" value={d.videoBefore} onChange={v => set('videoBefore', v)} />
          <VideoField api={api} studentId={d.studentId} label="After video" value={d.videoAfter} onChange={v => set('videoAfter', v)} hint="Optional" />
        </>
      )}
      <Field label={planned ? 'Plan for this lesson' : 'Next lesson objectives'}>
        <textarea className={`${inputCls} h-auto min-h-16 py-3`} value={d.objectives} maxLength={2000} onChange={e => set('objectives', e.target.value)} />
      </Field>
      {!planned && (
        <Field label="Practice before next lesson" hint="Optional note. Assign drills with targets under Practice.">
          <textarea className={`${inputCls} h-auto min-h-16 py-3`} value={d.homework} maxLength={2000} onChange={e => set('homework', e.target.value)} />
        </Field>
      )}
      {err && <Notice tone="error">{err}</Notice>}
      <FormButtons busy={busy} disabled={disabled} onCancel={onCancel} label={planned ? (draft.id ? 'Save' : 'Book lesson') : 'Save lesson'} />
    </form>
  )
}

export function CommentCard({ n, onDelete }: { n: CoachNote; onDelete?: () => void }) {
  return (
    <Card as="li">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="size-4 shrink-0 text-silver-400" aria-hidden />
          <span className="text-xs text-silver-500">{longDate(n.date)}{n.coachName ? ` · ${n.coachName}` : ''}</span>
        </div>
        {onDelete && <IconBtn label="Delete comment" onClick={onDelete} danger><Trash2 className="size-4" aria-hidden /></IconBtn>}
      </div>
      <p className="mt-1 whitespace-pre-line text-sm text-silver-200">{n.body}</p>
    </Card>
  )
}

/* ------------------------------- drills ------------------------------ */

export const blankDrill = (studentId: string, lessonId: string | null = null): DrillDraft => ({
  studentId, lessonId, title: '', category: 'putting', instructions: '', checklist: [], demo: '', attempts: 20, goal: 15, perWeek: 3, dueDate: null, done: false,
})

const freq = (n: number) => (n >= 14 ? 'Twice a day' : n === 7 ? 'Every day' : `${n}× a week`)

export function DrillForm({ api, draft, lessons, onSave, onCancel, disabled }: { api: CoachApi; draft: DrillDraft; lessons: CoachNote[]; onSave: (d: DrillDraft) => Promise<void>; onCancel: () => void; disabled?: boolean }) {
  const [d, setD] = useState(draft)
  const [list, setList] = useState(draft.checklist.join('\n'))
  const scored = d.attempts != null
  const { busy, err, run, setErr } = useSave()
  const set = <K extends keyof DrillDraft>(k: K, v: DrillDraft[K]) => setD({ ...d, [k]: v })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!linkOk(d.demo)) return setErr('Video links must start with https://')
    if (scored && d.goal != null && d.goal > (d.attempts ?? 0)) return setErr('The target cannot be more than the number of balls or tries.')
    void run(() => onSave({ ...d, checklist: list.split('\n').map(x => x.trim().slice(0, 120)).filter(Boolean).slice(0, 12) }))
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      {!draft.id && (
        <Field label="Start from a drill" hint="Then change anything you like">
          <select
            className={inputCls}
            value=""
            onChange={e => {
              const p = DRILL_PRESETS[Number(e.target.value)]
              if (!p) return
              setD({ ...d, ...p })
              setList(p.checklist.join('\n'))
            }}
          >
            <option value="">Choose…</option>
            {DRILL_CATS.map(c => (
              <optgroup key={c.id} label={c.name}>
                {DRILL_PRESETS.map((p, i) => (p.category === c.id ? <option key={i} value={i}>{p.title}</option> : null))}
              </optgroup>
            ))}
          </select>
        </Field>
      )}
      <Field label="Drill name">
        <input className={inputCls} value={d.title} maxLength={120} required onChange={e => set('title', e.target.value)} placeholder="e.g. Gate drill (6 ft)" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">
          <select className={inputCls} value={d.category} onChange={e => set('category', e.target.value as DrillDraft['category'])}>
            {DRILL_CATS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="How often">
          <select className={inputCls} value={d.perWeek} onChange={e => set('perWeek', Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 7, 14].map(n => <option key={n} value={n}>{freq(n)}</option>)}
          </select>
        </Field>
      </div>
      <Field label="How to do it">
        <textarea className={area} value={d.instructions} maxLength={2000} onChange={e => set('instructions', e.target.value)} />
      </Field>
      <Field label="Checklist" hint="One step per line (up to 12). The student ticks them off.">
        <textarea className={`${inputCls} h-auto min-h-16 py-3`} value={list} onChange={e => setList(e.target.value)} placeholder={'Warm up 10 balls\nSame routine every shot'} />
      </Field>
      <VideoField api={api} studentId={d.studentId} label="Demonstration video" value={d.demo} onChange={v => set('demo', v)} hint="Optional — show how it is done." />
      <label className="flex items-center gap-2 text-sm text-silver-200">
        <input type="checkbox" className="size-5 accent-white" checked={scored} onChange={e => setD({ ...d, attempts: e.target.checked ? 20 : null, goal: e.target.checked ? 15 : null })} />
        Keep a score each session
      </label>
      {scored && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Balls / tries">
            <input className={inputCls} type="number" inputMode="numeric" min={1} max={500} required value={d.attempts ?? ''} onChange={e => set('attempts', e.target.value ? Math.max(1, Math.min(500, Number(e.target.value))) : 1)} />
          </Field>
          <Field label="Target">
            <input className={inputCls} type="number" inputMode="numeric" min={0} max={d.attempts ?? 500} value={d.goal ?? ''} onChange={e => set('goal', e.target.value === '' ? null : Math.max(0, Number(e.target.value)))} />
          </Field>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Until" hint="Optional">
          <input className={inputCls} type="date" value={d.dueDate ?? ''} onChange={e => set('dueDate', e.target.value || null)} />
        </Field>
        <Field label="From lesson">
          <select className={inputCls} value={d.lessonId ?? ''} onChange={e => set('lessonId', e.target.value || null)}>
            <option value="">None</option>
            {lessons.filter(l => l.status === 'done').map(l => <option key={l.id} value={l.id}>{`${shortDay(l.date)}${l.title ? ' · ' + l.title : ''}`}</option>)}
          </select>
        </Field>
      </div>
      {err && <Notice tone="error">{err}</Notice>}
      <FormButtons busy={busy} disabled={disabled} onCancel={onCancel} label={draft.id ? 'Save' : 'Assign drill'} />
    </form>
  )
}

function LogLine({ l, drill, api, mode, canWrite, onChanged }: { l: PracticeLog; drill: Drill; api: CoachApi; mode: 'coach' | 'student'; canWrite: boolean; onChanged: () => void }) {
  const [reviewing, setReviewing] = useState(false)
  const [text, setText] = useState(l.feedback)
  const { busy, err, run } = useSave()
  const p = pct(l.made, l.attempts)
  const ticks = l.checklist.filter(Boolean).length
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="font-semibold text-white">{shortDay(l.date)}</span>
            {l.made != null && l.attempts && (
              <span className="tabular text-silver-200">
                {l.made}/{l.attempts} · {p}%{drill.goal != null && l.made >= drill.goal ? ' ✓' : ''}
              </span>
            )}
            {l.rating && <Stars value={l.rating} />}
          </div>
          {drill.checklist.length > 0 && <div className="mt-0.5 text-xs text-silver-500">Checklist {ticks}/{drill.checklist.length}</div>}
          {l.note && <p className="mt-1 text-sm text-silver-300">“{l.note}”</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {mode === 'coach' && !l.reviewedAt && <Badge tone="warn">To review</Badge>}
          {mode === 'student' && !l.reviewedAt && (
            <IconBtn label={`Delete practice on ${shortDay(l.date)}`} danger onClick={() => confirm('Delete this practice session?') && run(async () => (await api.deleteLog(l.id), await api.removeMedia(l.video).catch(() => {}), onChanged()))}>
              <Trash2 className="size-4" aria-hidden />
            </IconBtn>
          )}
        </div>
      </div>
      {l.video && (
        <div className="mt-2">
          <VideoView api={api} value={l.video} label="Practice video" />
        </div>
      )}
      {l.reviewedAt && l.feedback && !reviewing && (
        <p className="mt-2 rounded-lg bg-ink-850 px-3 py-2 text-sm text-silver-200">
          <b className="text-white">{mode === 'coach' ? 'Your review: ' : `${drill.coachName || 'Coach'}: `}</b>
          {l.feedback}
        </p>
      )}
      {mode === 'student' && l.reviewedAt && !l.feedback && <p className="mt-1 text-xs text-silver-500">Seen by your coach</p>}
      {mode === 'coach' &&
        (reviewing || !l.reviewedAt ? (
          <div className="mt-2 space-y-2">
            <textarea className={`${inputCls} h-auto min-h-14 py-2.5 text-sm`} maxLength={1000} value={text} onChange={e => setText(e.target.value)} placeholder="Feedback for the student (optional)" aria-label={`Feedback for practice on ${shortDay(l.date)}`} />
            <div className="flex gap-2">
              {reviewing && <Button className="!h-10 flex-1 text-sm" onClick={() => setReviewing(false)}>Cancel</Button>}
              <Button variant="primary" className="!h-10 flex-1 text-sm" disabled={busy || !canWrite} onClick={() => run(async () => (await api.reviewLog(l.id, text.trim()), setReviewing(false), onChanged()))}>
                <ClipboardCheck className="size-4" aria-hidden /> {busy ? 'Saving…' : text.trim() ? 'Send feedback' : 'Mark reviewed'}
              </Button>
            </div>
          </div>
        ) : (
          <button type="button" className="mt-1 text-xs font-semibold text-silver-400 underline" onClick={() => setReviewing(true)}>
            Edit review
          </button>
        ))}
      {err && <p className="mt-1 text-xs text-bad">{err}</p>}
    </li>
  )
}

function LogForm({ api, drill, onSaved, onCancel, canWrite }: { api: CoachApi; drill: Drill; onSaved: () => void; onCancel: () => void; canWrite: boolean }) {
  const [l, setL] = useState<LogDraft>({ drillId: drill.id, date: today(), made: null, attempts: drill.attempts, checklist: drill.checklist.map(() => false), rating: null, note: '', video: '' })
  const { busy, err, run, setErr } = useSave()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (drill.attempts != null && (l.made == null || l.attempts == null)) return setErr('Enter how many you made.')
    if (l.made != null && l.attempts != null && l.made > l.attempts) return setErr('Made cannot be more than the number of balls.')
    if (!linkOk(l.video)) return setErr('Video links must start with https://')
    void run(async () => {
      await api.logPractice(l)
      onSaved()
    })
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-xl border border-white/10 bg-ink-850 p-3">
      <Field label="Date">
        <input type="date" className={inputCls} max={today()} value={l.date} onChange={e => setL({ ...l, date: e.target.value || today() })} />
      </Field>
      {drill.attempts != null && (
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <Field label="Made">
            <input className={`${inputCls} text-center text-lg`} type="number" inputMode="numeric" min={0} max={l.attempts ?? 500} required value={l.made ?? ''} onChange={e => setL({ ...l, made: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })} />
          </Field>
          <span className="pb-3 text-sm text-silver-400">of</span>
          <Field label="Balls">
            <input className={`${inputCls} text-center text-lg`} type="number" inputMode="numeric" min={1} max={500} required value={l.attempts ?? ''} onChange={e => setL({ ...l, attempts: e.target.value ? Math.max(1, Number(e.target.value)) : null })} />
          </Field>
        </div>
      )}
      {drill.checklist.length > 0 && (
        <Field label="Checklist" group>
          <ul className="space-y-1">
            {drill.checklist.map((c, i) => (
              <li key={i}>
                <label className="flex min-h-10 items-center gap-3 text-sm text-silver-200">
                  <input type="checkbox" className="size-5 accent-white" checked={!!l.checklist[i]} onChange={e => setL({ ...l, checklist: l.checklist.map((x, j) => (j === i ? e.target.checked : x)) })} />
                  {c}
                </label>
              </li>
            ))}
          </ul>
        </Field>
      )}
      <Field label="How did it go?" group>
        <Stars value={l.rating} onChange={v => setL({ ...l, rating: v })} />
      </Field>
      <Field label="Note for your coach" hint="Optional">
        <textarea className={`${inputCls} h-auto min-h-14 py-2.5`} maxLength={500} value={l.note} onChange={e => setL({ ...l, note: e.target.value })} />
      </Field>
      <VideoField api={api} studentId={drill.studentId} label="Video for your coach" value={l.video} onChange={v => setL({ ...l, video: v })} hint="Optional. Film a few swings or putts (up to 50 MB), or paste a link." />
      {err && <Notice tone="error">{err}</Notice>}
      {!canWrite && <p className="text-xs text-warn">You’re offline. Connect to save this session.</p>}
      <FormButtons busy={busy} disabled={!canWrite} onCancel={onCancel} label="Save practice" />
    </form>
  )
}

export function DrillCard({ drill, logs, api, mode, canWrite, onChanged, onEdit, onDelete, onToggleDone, lesson }: {
  drill: Drill; logs: PracticeLog[]; api: CoachApi; mode: 'coach' | 'student'; canWrite: boolean; onChanged: () => void; onEdit?: () => void; onDelete?: () => void; onToggleDone?: () => void; lesson?: CoachNote
}) {
  const [logging, setLogging] = useState(false)
  const [all, setAll] = useState(false)
  const st = drillStats(drill, logs)
  const mine = logs.filter(l => l.drillId === drill.id)
  const shown = all ? mine : mine.slice(0, 3)
  const toReview = mine.filter(l => !l.reviewedAt).length
  // Opens by itself when there is practice to review; then stays as the coach leaves it.
  const [open, setOpen] = useState(mode === 'coach' && toReview > 0)
  useEffect(() => {
    if (mode === 'coach' && toReview > 0) setOpen(true)
  }, [mode, toReview])
  return (
    <Card as="li">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Dumbbell className="size-4 shrink-0 text-silver-400" aria-hidden />
            <span className="font-semibold text-white">{drill.title}</span>
            <Badge>{catName(drill.category)}</Badge>
            {drill.done && <Badge tone="good">Finished</Badge>}
          </div>
          <div className="mt-0.5 text-xs text-silver-500">
            {freq(drill.perWeek)}
            {drill.attempts ? ` · target ${drill.goal ?? '–'} of ${drill.attempts}` : ''}
            {drill.dueDate ? ` · until ${shortDay(drill.dueDate)}` : ''}
            {mode === 'student' && drill.coachName ? ` · ${drill.coachName}` : ''}
          </div>
          {lesson && <div className="mt-0.5 text-xs text-silver-500">From lesson {shortDay(lesson.date)}{lesson.title ? ` · ${lesson.title}` : ''}</div>}
        </div>
        {(onEdit || onDelete) && (
          <div className="flex shrink-0">
            {onEdit && <IconBtn label={`Edit ${drill.title}`} onClick={onEdit}><Pencil className="size-4" aria-hidden /></IconBtn>}
            {onDelete && <IconBtn label={`Delete ${drill.title}`} onClick={onDelete} danger><Trash2 className="size-4" aria-hidden /></IconBtn>}
          </div>
        )}
      </div>
      {drill.instructions && <p className="mt-2 whitespace-pre-line text-sm text-silver-200">{drill.instructions}</p>}
      {drill.checklist.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm text-silver-300">
          {drill.checklist.map((c, i) => (
            <li key={i} className="flex gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-silver-500" aria-hidden /> {c}
            </li>
          ))}
        </ul>
      )}
      {drill.demo && (
        <div className="mt-2">
          <VideoView api={api} value={drill.demo} label="Watch demonstration" />
        </div>
      )}
      <div className="mt-3 grid grid-cols-[1fr_auto] items-center gap-2 rounded-xl bg-ink-850 px-3 py-2.5">
        {!drill.done ? <WeekDots done={st.week} target={drill.perWeek} /> : <span className="text-xs text-silver-400">{st.total} session{st.total === 1 ? '' : 's'} logged</span>}
        <span className="tabular text-right text-xs text-silver-300">
          {st.avg != null ? `avg ${st.avg}% · best ${st.best}%` : `${st.total} logged`}
          {st.trend != null && Math.abs(st.trend) >= 1 ? <span className="block">{st.trend > 0 ? `▲ ${st.trend} pts better` : `▼ ${-st.trend} pts`}</span> : null}
        </span>
      </div>
      {mode === 'student' && !drill.done && (
        logging ? (
          <LogForm api={api} drill={drill} canWrite={canWrite} onCancel={() => setLogging(false)} onSaved={() => (setLogging(false), onChanged())} />
        ) : (
          <Button variant={st.doneToday ? 'secondary' : 'primary'} className="mt-3 w-full" onClick={() => setLogging(true)}>
            <Plus className="size-4" aria-hidden /> {st.doneToday ? 'Log another session' : 'Log practice'}
          </Button>
        )
      )}
      {mine.length > 0 && (
        <details className="mt-3" open={open} onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer list-none text-xs font-semibold uppercase tracking-[0.12em] text-silver-400">
            Practice log ({mine.length}){mode === 'coach' && toReview ? ` · ${toReview} to review` : ''}
          </summary>
          <ul className="divide-y divide-white/[0.06]">
            {shown.map(l => <LogLine key={l.id} l={l} drill={drill} api={api} mode={mode} canWrite={canWrite} onChanged={onChanged} />)}
          </ul>
          {mine.length > shown.length && (
            <button type="button" className="text-xs font-semibold text-silver-300 underline" onClick={() => setAll(true)}>
              Show all {mine.length}
            </button>
          )}
        </details>
      )}
      {onToggleDone && (
        <Button className="mt-3 w-full !h-10 text-sm" onClick={onToggleDone} disabled={!canWrite}>
          {drill.done ? 'Make active again' : 'Mark drill finished'}
        </Button>
      )}
    </Card>
  )
}

/* ----------------------------- assessment ---------------------------- */

export const blankAssessment = (studentId: string, kind: 'initial' | 'progress', from?: Assessment, handicap?: number | null): AssessmentDraft => ({
  studentId, kind, date: today(), scores: { ...(from?.scores ?? {}) }, handicap: handicap ?? from?.handicap ?? null, strengths: '', improvements: '', recommendations: '', notes: '',
})

export function AssessmentForm({ draft, onSave, onCancel, disabled }: { draft: AssessmentDraft; onSave: (a: AssessmentDraft) => Promise<void>; onCancel: () => void; disabled?: boolean }) {
  const [a, setA] = useState(draft)
  const { busy, err, run } = useSave()
  return (
    <form onSubmit={(e: FormEvent) => (e.preventDefault(), run(() => onSave(a)))} className="space-y-3">
      <Segmented label="Assessment type" value={a.kind} options={[{ value: 'initial', label: 'Initial' }, { value: 'progress', label: 'Progress' }]} onChange={v => setA({ ...a, kind: v })} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date">
          <input type="date" className={inputCls} max={today()} value={a.date} onChange={e => setA({ ...a, date: e.target.value || today() })} required />
        </Field>
        <Field label="Handicap">
          <input className={inputCls} type="number" inputMode="decimal" step="0.1" min={-10} max={54} value={a.handicap ?? ''} onChange={e => setA({ ...a, handicap: e.target.value === '' ? null : Math.max(-10, Math.min(54, Number(e.target.value))) })} />
        </Field>
      </div>
      <Field label="Skill scores (1 = beginner, 10 = tour level)" group>
        <ul className="space-y-1">
          {SKILLS.map(s => {
            const v = a.scores[s.id] ?? 0
            return (
              <li key={s.id} className="grid grid-cols-[7.5rem_1fr_2rem] items-center gap-2">
                <span className="text-sm text-silver-200">{s.name}</span>
                <input type="range" min={0} max={10} step={1} value={v} className="w-full accent-white" aria-label={`${s.name} score`} onChange={e => setA({ ...a, scores: { ...a.scores, [s.id]: Number(e.target.value) } })} />
                <span className="tabular text-right text-sm font-semibold text-white">{v || '–'}</span>
              </li>
            )
          })}
        </ul>
        <span className="mt-1 block text-xs text-silver-500">Leave at – to skip a skill.</span>
      </Field>
      <Field label="Strengths">
        <textarea className={area} maxLength={2000} value={a.strengths} onChange={e => setA({ ...a, strengths: e.target.value })} />
      </Field>
      <Field label="Areas to improve">
        <textarea className={area} maxLength={2000} value={a.improvements} onChange={e => setA({ ...a, improvements: e.target.value })} />
      </Field>
      <Field label="Coach recommendations">
        <textarea className={area} maxLength={2000} value={a.recommendations} onChange={e => setA({ ...a, recommendations: e.target.value })} />
      </Field>
      <Field label="Coach evaluation / notes" hint="Optional">
        <textarea className={area} maxLength={3000} value={a.notes} onChange={e => setA({ ...a, notes: e.target.value })} />
      </Field>
      {err && <Notice tone="error">{err}</Notice>}
      <FormButtons busy={busy} disabled={disabled} onCancel={onCancel} label="Save assessment" />
    </form>
  )
}

/** Skill scores: first assessment against the latest. */
export function SkillCompare({ list }: { list: Assessment[] }) {
  const { first, latest } = assessmentPair(list)
  if (!first) return null
  const cur = latest ?? first
  const a0 = avgScore(first)
  const a1 = avgScore(cur)
  return (
    <div>
      <div className="mb-3 flex items-center justify-between text-xs text-silver-400">
        <span>{latest ? `${longDate(first.date)} → ${longDate(latest.date)}` : longDate(first.date)}</span>
        {a0 != null && a1 != null && <span className="tabular">Average {latest ? `${a0} → ` : ''}<b className="text-white">{a1}</b>/10</span>}
      </div>
      <ul className="space-y-2.5" aria-label="Skill scores">
        {SKILLS.map(s => {
          const v0 = first.scores[s.id]
          const v1 = cur.scores[s.id]
          if (!v0 && !v1) return null
          const ch = latest && v0 && v1 ? v1 - v0 : 0
          return (
            <li key={s.id} className="grid grid-cols-[7rem_1fr_3.5rem] items-center gap-3 text-sm" title={`${s.name}: ${latest ? `${v0 ?? '–'} → ` : ''}${v1 ?? '–'}`}>
              <span className="truncate text-silver-300">{s.name}</span>
              <span className="relative h-2.5 rounded-full bg-white/[0.05]">
                {latest && v0 ? <span className="absolute inset-y-0 left-0 rounded-full bg-silver-500/70" style={{ width: `${v0 * 10}%` }} /> : null}
                {v1 ? <span className="absolute left-0 top-[3px] h-1 rounded-full bg-white" style={{ width: `${v1 * 10}%` }} /> : null}
              </span>
              <span className="tabular text-right text-silver-200">
                {v1 ?? '–'}
                {ch ? <span className={cx('ml-1 text-xs', ch > 0 ? 'text-good' : 'text-bad')}>{ch > 0 ? `+${ch}` : ch}</span> : null}
              </span>
            </li>
          )
        })}
      </ul>
      {latest && (
        <p className="mt-2 flex items-center gap-3 text-xs text-silver-500">
          <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-4 rounded-full bg-silver-500/70" /> First</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block h-1 w-4 rounded-full bg-white" /> Latest</span>
        </p>
      )}
    </div>
  )
}

export function AssessmentCard({ a, onEdit, onDelete }: { a: Assessment; onEdit?: () => void; onDelete?: () => void }) {
  const s = avgScore(a)
  return (
    <Card as="li">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <GraduationCap className="size-4 text-silver-400" aria-hidden />
            <span className="font-semibold text-white">{a.kind === 'initial' ? 'Initial assessment' : 'Progress assessment'}</span>
          </div>
          <div className="mt-0.5 text-xs text-silver-500">
            {longDate(a.date)}
            {s != null ? ` · average ${s}/10` : ''}
            {a.handicap != null ? ` · handicap ${a.handicap}` : ''}
            {a.coachName ? ` · ${a.coachName}` : ''}
          </div>
        </div>
        {(onEdit || onDelete) && (
          <div className="flex shrink-0">
            {onEdit && <IconBtn label="Edit assessment" onClick={onEdit}><Pencil className="size-4" aria-hidden /></IconBtn>}
            {onDelete && <IconBtn label="Delete assessment" onClick={onDelete} danger><Trash2 className="size-4" aria-hidden /></IconBtn>}
          </div>
        )}
      </div>
      <Detail label="Strengths">{a.strengths}</Detail>
      <Detail label="Areas to improve">{a.improvements}</Detail>
      <Detail label="Coach recommendations">{a.recommendations}</Detail>
      <Detail label="Coach evaluation">{a.notes}</Detail>
    </Card>
  )
}

/* ------------------------------ timeline ----------------------------- */

const tlIcon = { assessment: GraduationCap, package: Package, lesson: ClipboardList, planned: CalendarClock, drill: Dumbbell, practice: Flag, review: ClipboardCheck }

export function Timeline({ items }: { items: TimelineItem[] }) {
  const ref = useRef<HTMLOListElement>(null)
  useEffect(() => {
    ref.current?.querySelector('[data-now]')?.scrollIntoView({ block: 'center' })
  }, [])
  if (!items.length) return <p className="text-sm text-silver-400">Nothing yet. The timeline fills in as assessments, lessons and practice are added.</p>
  const t = today()
  const nowAt = items.findIndex(i => i.date > t)
  return (
    <ol ref={ref} className="relative ml-4 border-l border-white/10">
      {items.map((i, k) => {
        const Icon = tlIcon[i.kind]
        const future = i.date > t
        return (
          <li key={i.key} className="relative pb-5 pl-7" {...(k === nowAt ? { 'data-now': '' } : {})}>
            {k === nowAt && <div className="-ml-7 mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-silver-400"><span className="h-px flex-1 bg-white/20" />Today<span className="h-px flex-1 bg-white/20" /></div>}
            <span className={cx('absolute -left-[15px] grid size-[30px] place-items-center rounded-full border', future ? 'border-dashed border-silver-500 bg-ink-950 text-silver-400' : i.kind === 'assessment' ? 'border-white bg-white text-ink-950' : 'border-white/15 bg-ink-800 text-silver-100')} style={k === nowAt ? { top: '2.1rem' } : { top: 0 }}>
              <Icon className="size-3.5" aria-hidden />
            </span>
            <div className="text-[11px] text-silver-500">{longDate(i.date)}</div>
            <div className={cx('font-semibold', future ? 'text-silver-300' : 'text-white')}>{i.title}</div>
            {i.detail && <div className="mt-0.5 text-sm text-silver-400">{i.detail}</div>}
          </li>
        )
      })}
    </ol>
  )
}

/* --------------------------- improvement row -------------------------- */

export function Change({ value, unit = '', better = 'up', digits = 1 }: { value: number | null; unit?: string; better?: 'up' | 'down'; digits?: number }) {
  if (value == null) return <span className="text-silver-500">–</span>
  const good = better === 'up' ? value > 0 : value < 0
  if (Math.abs(value) < 0.05) return <span className="text-silver-300">same</span>
  return (
    <span className={cx('inline-flex items-center gap-0.5 font-semibold', good ? 'text-good' : 'text-bad')}>
      <TrendingUp className={cx('size-3.5', !(value > 0) && 'rotate-180')} aria-hidden />
      {value > 0 ? '+' : ''}
      {value.toFixed(digits)}
      {unit}
    </span>
  )
}

export const CloseX = ({ onClick }: { onClick: () => void }) => (
  <IconBtn label="Close" onClick={onClick}><X className="size-4" aria-hidden /></IconBtn>
)
