import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronLeft, ChevronRight, MapPin, Minus, Plus } from 'lucide-react'
import { db, mutateRound } from '../lib/db'
import { findCourseHole, nextHoleIndex } from '../lib/rounds'
import { fmt, holeGir, roundTotals } from '../lib/stats'
import type { FairwayResult, HoleScore } from '../lib/types'
import { useProfile } from '../hooks/useData'
import { useGeolocation } from '../hooks/useGeolocation'
import { GpsStatus, GreenNumbers } from '../components/GpsPanel'
import ShotTracker from '../components/ShotTracker'
import { greenCenter } from '../lib/geo'
import { Button, ButtonLink, Card, EmptyState, Spinner, cx } from '../components/ui'

function Stepper({ label, value, onStep, onSet, min, max, placeholder }: { label: string; value: number | null; onStep: (d: 1 | -1) => void; onSet: (v: number) => void; min: number; max: number; placeholder: number }) {
  const v = value
  return (
    <div>
      <div className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-silver-400">{label}</div>
      <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-ink-850 p-1.5">
        <button type="button" aria-label={`${label} minus one`} disabled={v != null && v <= min} onClick={() => onStep(-1)} className="grid size-14 place-items-center rounded-xl bg-ink-800 text-silver-100 active:bg-ink-700 disabled:opacity-30">
          <Minus className="size-5" />
        </button>
        <button type="button" onClick={() => v == null && onSet(placeholder)} className={cx('tabular min-w-16 text-center text-4xl font-bold', v == null ? 'text-silver-500' : 'text-white')} aria-label={`${label}: ${v ?? 'not entered, tap to set ' + placeholder}`}>
          {v ?? '–'}
        </button>
        <button type="button" aria-label={`${label} plus one`} disabled={v != null && v >= max} onClick={() => onStep(1)} className="grid size-14 place-items-center rounded-xl bg-ink-800 text-silver-100 active:bg-ink-700 disabled:opacity-30">
          <Plus className="size-5" />
        </button>
      </div>
    </div>
  )
}

function Choice<T extends string>({ value, options, onChange, label }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T | null) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1.5">
      {options.map(o => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(value === o.value ? null : o.value)} className={cx('h-11 rounded-xl border text-sm font-semibold', value === o.value ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-850 text-silver-200')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export default function RoundPlay() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  const { units } = useProfile()
  const round = useLiveQuery(() => db.rounds.get(id).then(r => r ?? null), [id])
  const course = useLiveQuery(() => (round?.courseId ? db.courses.get(round.courseId) : undefined), [round?.courseId])
  const gps = useGeolocation()
  const chips = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState(false)

  const idxParam = params.get('hole')
  const idx = round ? Math.min(round.holes.length - 1, Math.max(0, idxParam ? Number(idxParam) - 1 : nextHoleIndex(round))) : 0

  // Open on the first hole without a score, then stay on it while scoring.
  const ready = !!round
  useEffect(() => {
    if (ready && !idxParam) setParams({ hole: String(idx + 1) }, { replace: true })
  }, [ready, idxParam, idx, setParams])

  useEffect(() => {
    chips.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [idx])

  if (round === undefined) return <Spinner />
  if (round === null || round.deleted) return <EmptyState icon={<MapPin className="size-5" />} title="Round not found" body="It may have been deleted." action={<ButtonLink to="/scorecard">Scorecard</ButtonLink>} />

  const hole = round.holes[idx]
  const courseHole = findCourseHole(course ?? undefined, hole.loop, hole.ref)
  const t = roundTotals(round)
  const goto = (i: number) => setParams({ hole: String(i + 1) }, { replace: true })
  // Each change is worked out from the latest saved hole, so fast taps all count.
  const update = (patch: Partial<HoleScore> | ((h: HoleScore) => Partial<HoleScore>)) =>
    void mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, i) => (i === idx ? { ...h, ...(typeof patch === 'function' ? patch(h) : patch) } : h)) }))
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
  const stepScore = (d: 1 | -1) =>
    update(h => {
      const strokes = h.strokes == null ? (d === 1 ? h.par : Math.max(1, h.par - 1)) : clamp(h.strokes + d, 1, 15)
      return { strokes, putts: h.putts != null && h.putts > strokes ? strokes : h.putts }
    })
  const stepPutts = (d: 1 | -1) => update(h => ({ putts: h.putts == null ? (d === 1 ? 2 : 1) : clamp(h.putts + d, 0, Math.min(6, h.strokes ?? 6)) }))
  const gir = holeGir(hole)
  const isLast = idx === round.holes.length - 1

  const finish = async () => {
    const missing = round.holes.filter(h => h.strokes == null).length
    if (missing && !confirm(`${missing} hole${missing === 1 ? ' has' : 's have'} no score. Finish the round anyway?`)) return
    setSaving(true)
    await mutateRound(round.id, r => ({ ...r, status: 'complete' }))
    nav(`/rounds/${round.id}`, { replace: true })
  }

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link to="/scorecard" className="-ml-1 inline-flex items-center gap-1 text-sm text-silver-400">
          <ChevronLeft className="size-4" aria-hidden /> Scorecard
        </Link>
        <div className="tabular text-right text-sm">
          <span className="text-silver-400">Thru {t.holesPlayed} · </span>
          <b className="text-white">{t.holesPlayed ? `${t.strokes} (${fmt.toPar(t.toPar)})` : '–'}</b>
        </div>
      </div>
      <h1 className="truncate text-sm font-semibold text-silver-300">{round.courseName}</h1>

      {/* Hole chips */}
      <div ref={chips} className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Holes">
        {round.holes.map((h, i) => (
          <button
            key={h.number}
            type="button"
            role="tab"
            aria-selected={i === idx}
            aria-current={i === idx}
            onClick={() => goto(i)}
            className={cx('tabular grid h-11 min-w-11 shrink-0 place-items-center rounded-xl border text-sm font-semibold', i === idx ? 'border-white bg-white text-ink-950' : h.strokes != null ? 'border-white/10 bg-ink-800 text-white' : 'border-white/10 text-silver-400')}
          >
            {h.number}
          </button>
        ))}
      </div>

      <Card className="mt-3">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-silver-400">Hole {hole.number}{hole.loop && hole.loop !== 'Main' ? ` · ${hole.loop} ${hole.ref}` : ''}</div>
            <div className="text-silver mt-0.5 text-4xl font-bold">Par {hole.par}</div>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className="grid size-9 place-items-center rounded-lg bg-ink-800 text-silver-200 disabled:opacity-30" aria-label="Lower par" disabled={hole.par <= 3} onClick={() => update(h => ({ par: clamp(h.par - 1, 3, 6) }))}><Minus className="size-4" /></button>
            <span className="text-xs text-silver-500">par</span>
            <button type="button" className="grid size-9 place-items-center rounded-lg bg-ink-800 text-silver-200 disabled:opacity-30" aria-label="Raise par" disabled={hole.par >= 6} onClick={() => update(h => ({ par: clamp(h.par + 1, 3, 6) }))}><Plus className="size-4" /></button>
          </div>
        </div>
        {courseHole?.handicap ? <div className="mt-1 text-xs text-silver-500">Stroke index {courseHole.handicap}</div> : null}

        {round.courseId && (
          <div className="mt-4 space-y-2">
            <GreenNumbers fix={gps.fix} stale={gps.stale} green={courseHole?.green} units={units} compact />
            <GpsStatus status={gps.status} stale={gps.stale} fix={gps.fix} onStart={gps.start} />
            <ButtonLink to={`/gps?round=${round.id}&hole=${hole.number}`} variant="ghost" className="h-10 w-full">
              <MapPin className="size-4" aria-hidden /> Open map & mark shots
            </ButtonLink>
          </div>
        )}
      </Card>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <Stepper label="Score" value={hole.strokes} min={1} max={15} placeholder={hole.par} onStep={stepScore} onSet={v => update({ strokes: v })} />
        <Stepper label="Putts" value={hole.putts} min={0} max={Math.min(6, hole.strokes ?? 6)} placeholder={2} onStep={stepPutts} onSet={v => update({ putts: v })} />
      </div>

      <Card className="mt-3 space-y-4">
        {hole.par > 3 && (
          <div>
            <div className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-silver-400">Fairway (tee shot)</div>
            <Choice<FairwayResult>
              label="Fairway"
              value={hole.fairway}
              onChange={v => update({ fairway: v })}
              options={[{ value: 'left', label: '← Left' }, { value: 'hit', label: 'Hit' }, { value: 'right', label: 'Right →' }, { value: 'short', label: 'Short' }]}
            />
          </div>
        )}
        <div>
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-silver-400">Green in regulation</span>
            {hole.gir === null && gir !== null && <span className="text-[11px] text-silver-500">Worked out from score & putts</span>}
          </div>
          <Choice<'yes' | 'no'>
            label="Green in regulation"
            value={gir == null ? null : gir ? 'yes' : 'no'}
            onChange={v => update({ gir: v == null ? null : v === 'yes' })}
            options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
          />
        </div>
      </Card>

      <div className="mt-3">
        <ShotTracker key={hole.number} hole={hole} units={units} green={greenCenter(courseHole?.green)} line={courseHole?.line} onChange={update} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button disabled={idx === 0} onClick={() => goto(idx - 1)}>
          <ChevronLeft className="size-4" aria-hidden /> Hole {idx}
        </Button>
        {isLast ? (
          <Button variant="primary" disabled={saving} onClick={finish}>
            <Check className="size-4" aria-hidden /> Finish round
          </Button>
        ) : (
          <Button variant="primary" onClick={() => goto(idx + 1)}>
            Hole {idx + 2} <ChevronRight className="size-4" aria-hidden />
          </Button>
        )}
      </div>
      {!isLast && round.status === 'in_progress' && (
        <button type="button" onClick={finish} className="mt-4 w-full text-center text-sm font-medium text-silver-400 underline-offset-4 hover:underline">
          Finish round now
        </button>
      )}
    </>
  )
}
