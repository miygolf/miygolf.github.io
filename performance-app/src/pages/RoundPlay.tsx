import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronLeft, ChevronRight, MapPin, Minus, Plus, Trophy, LocateFixed, Settings2 } from 'lucide-react'
import { db, mutateRound } from '../lib/db'
import { findCourseHole, nextHoleIndex, withStrokeIndex } from '../lib/rounds'
import { fmt, holeGir, roundTotals } from '../lib/stats'
import { gameName, offLowest, playersOf, stableford, standing } from '../lib/games'
import { strokesReceived } from '../lib/handicap'
import { holeHistory } from '../lib/insights'
import type { FairwayResult, HoleScore } from '../lib/types'
import { useProfile, useRounds } from '../hooks/useData'
import { useGeolocation } from '../hooks/useGeolocation'
import { GpsStatus, GreenNumbers } from '../components/GpsPanel'
import ShotTracker from '../components/ShotTracker'
import ScoreEntry, { PartnerScores } from '../components/HoleScore'
import Leaderboard from '../components/Leaderboard'
import RoundEdit from '../components/RoundEdit'
import Sheet from '../components/Sheet'
import { greenCenter } from '../lib/geo'
import { Button, ButtonLink, Card, EmptyState, Spinner, cx } from '../components/ui'

const head = 'text-xs font-medium uppercase tracking-[0.14em] text-silver-400'

function Choice<T extends string>({ value, options, onChange, label }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T | null) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1.5">
      {options.map(o => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(value === o.value ? null : o.value)} className={cx('h-11 rounded-xl border text-sm font-semibold', value === o.value ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-850 text-silver-200 active:bg-ink-700')}>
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
  const saved = useLiveQuery(() => db.rounds.get(id).then(r => r ?? null), [id])
  const course = useLiveQuery(() => (saved?.courseId ? db.courses.get(saved.courseId) : undefined), [saved?.courseId])
  const rounds = useRounds()
  const gps = useGeolocation()
  const chips = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState(false)
  const [board, setBoard] = useState(false)
  const [edit, setEdit] = useState(false)
  const round = saved && withStrokeIndex(saved, course)

  const idxParam = params.get('hole')
  const idx = round ? Math.min(round.holes.length - 1, Math.max(0, idxParam ? (Number(idxParam) || 1) - 1 : nextHoleIndex(round))) : 0

  // Open on the first hole without a score, then stay on it while scoring.
  const ready = !!round
  useEffect(() => {
    if (ready && !idxParam) setParams({ hole: String(idx + 1) }, { replace: true })
  }, [ready, idxParam, idx, setParams])

  useEffect(() => {
    chips.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [idx, ready])

  if (round === undefined) return <Spinner />
  if (round === null || round.deleted) return <EmptyState icon={<MapPin className="size-5" />} title="Round not found" body="It may have been deleted." action={<ButtonLink to="/scorecard">Scorecard</ButtonLink>} />

  const hole = round.holes[idx]
  const courseHole = findCourseHole(course ?? undefined, hole.loop, hole.ref)
  const t = roundTotals(round)
  const goto = (i: number) => {
    setParams({ hole: String(i + 1) }, { replace: true })
    window.scrollTo({ top: 0 })
  }
  // Each change is worked out from the latest saved hole, so fast taps all count.
  const update = (patch: Partial<HoleScore> | ((h: HoleScore) => Partial<HoleScore>)) =>
    void mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, i) => (i === idx ? { ...h, ...(typeof patch === 'function' ? patch(h) : patch) } : h)) }))
  const scorePartner = (pid: string, fn: (s: number | null) => number | null) =>
    void mutateRound(round.id, r => ({ ...r, partners: r.partners?.map(p => (p.id === pid ? { ...p, strokes: r.holes.map((_, i) => (i === idx ? fn(p.strokes[i] ?? null) : (p.strokes[i] ?? null))) } : p)) }))
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
  const gir = holeGir(hole)
  const isLast = idx === round.holes.length - 1

  const partners = round.partners ?? []
  const game = round.game ?? 'stroke'
  const offLow = game === 'match' || game === 'skins'
  // Strokes on this hole, by the rules of the game being played.
  const got = offLow ? offLowest(round.holes, playersOf(round)).map(a => a[idx]) : playersOf(round).map(p => strokesReceived(round.holes, p.hcp)[idx])
  const lead = standing(round)
  const past = round.courseId && rounds && hole.ref != null ? holeHistory(rounds.filter(r => r.id !== round.id && !r.sample), round.courseId).get(`${hole.loop ?? 'Main'}#${hole.ref}`) : undefined

  const finish = async () => {
    const missing = round.holes.filter(h => h.strokes == null).length
    if (missing && !confirm(`${missing} hole${missing === 1 ? ' has' : 's have'} no score. Finish the round anyway?`)) return
    setSaving(true)
    await mutateRound(round.id, r => ({ ...withStrokeIndex(r, course ?? undefined), status: 'complete' }))
    nav(`/rounds/${round.id}`, { replace: true })
  }

  return (
    <>
      <div className="mb-1 flex items-center justify-between gap-2">
        <Link to="/scorecard" className="-ml-1 inline-flex h-9 items-center gap-1 text-sm text-silver-400">
          <ChevronLeft className="size-4" aria-hidden /> Scorecard
        </Link>
        <div className="tabular text-right text-sm" aria-live="polite">
          <span className="text-silver-400">Thru {t.holesPlayed} · </span>
          <b className="text-white">{t.holesPlayed ? `${t.strokes} (${fmt.toPar(t.toPar)})` : '–'}</b>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-silver-300">{round.courseName}</h1>
        <button type="button" onClick={() => setEdit(true)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-silver-400 active:bg-white/5">
          <Settings2 className="size-4" aria-hidden /> Details
        </button>
      </div>

      {/* Hole chips */}
      <div ref={chips} className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Holes">
        {round.holes.map((h, i) => (
          <button
            key={h.number}
            type="button"
            aria-current={i === idx}
            aria-label={`Hole ${h.number}${h.strokes != null ? `, score ${h.strokes}` : ', no score'}`}
            onClick={() => goto(i)}
            className={cx('tabular flex h-12 min-w-11 shrink-0 flex-col items-center justify-center rounded-xl border text-sm font-semibold leading-none', i === idx ? 'border-white bg-white text-ink-950' : h.strokes != null ? 'border-white/10 bg-ink-800 text-white' : 'border-white/10 text-silver-400')}
          >
            {h.number}
            <span className={cx('mt-1 text-[10px] font-medium', i === idx ? 'opacity-75' : 'text-silver-400')}>{h.strokes != null ? fmt.toPar(h.strokes - h.par) : '·'}</span>
          </button>
        ))}
      </div>

      {(partners.length > 0 || game !== 'stroke') && (
        <button type="button" onClick={() => setBoard(true)} className="mt-3 flex w-full items-center gap-3 rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5 text-left active:bg-ink-800">
          <Trophy className="size-4 shrink-0 text-silver-300" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-sm">
            <span className="text-silver-400">{gameName(game)} · </span>
            <b className="text-white">{lead ?? 'No scores yet'}</b>
          </span>
          <ChevronRight className="size-4 text-silver-500" aria-hidden />
        </button>
      )}

      <Card className="mt-3">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-silver-400">Hole {hole.number}{hole.loop && hole.loop !== 'Main' ? ` · ${hole.loop} ${hole.ref}` : ''}</div>
            <div className="text-silver mt-0.5 text-4xl font-bold">Par {hole.par}</div>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className="grid size-10 place-items-center rounded-lg bg-ink-800 text-silver-200 disabled:opacity-30" aria-label="Lower par" disabled={hole.par <= 3} onClick={() => update(h => ({ par: clamp(h.par - 1, 3, 6) }))}><Minus className="size-4" /></button>
            <span className="text-xs text-silver-500">par</span>
            <button type="button" className="grid size-10 place-items-center rounded-lg bg-ink-800 text-silver-200 disabled:opacity-30" aria-label="Raise par" disabled={hole.par >= 6} onClick={() => update(h => ({ par: clamp(h.par + 1, 3, 6) }))}><Plus className="size-4" /></button>
          </div>
        </div>
        {(hole.si || got[0] !== 0 || past) && (
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-silver-400">
            {hole.si ? <span>Stroke index {hole.si}</span> : null}
            {got[0] > 0 && <span className="font-semibold text-silver-200">You get {got[0]} stroke{got[0] === 1 ? '' : 's'}</span>}
            {got[0] < 0 && <span className="font-semibold text-silver-200">You give {-got[0]}</span>}
            {past && <span>Your average here {past.average.toFixed(1)} · best {past.best}</span>}
          </div>
        )}

        {round.courseId && (
          <div className="mt-4 space-y-2">
            {gps.status !== 'idle' && <GreenNumbers fix={gps.fix} stale={gps.stale} green={courseHole?.green} units={units} compact />}
            {gps.status !== 'idle' && <GpsStatus status={gps.status} stale={gps.stale} fix={gps.fix} onStart={gps.start} />}
            <div className={cx('grid gap-2', gps.status === 'idle' && 'grid-cols-2')}>
              {gps.status === 'idle' && (
                <Button className="h-11 !px-2" onClick={gps.start}><LocateFixed className="size-4" aria-hidden /> Turn on GPS</Button>
              )}
              <ButtonLink to={`/gps?round=${round.id}&hole=${hole.number}`} className="h-11 !px-2">
                <MapPin className="size-4" aria-hidden /> {gps.status === 'idle' ? 'Hole map' : 'Map, distances & shots'}
              </ButtonLink>
            </div>
          </div>
        )}
      </Card>

      <Card className="mt-3">
        <ScoreEntry hole={hole} onChange={update} />
        {hole.strokes != null && game === 'stableford' && <p className="mt-3 text-sm text-silver-400">Stableford: <b className="text-white">{stableford(hole.strokes, hole.par, got[0])} points</b></p>}
      </Card>

      {partners.length > 0 && (
        <Card className="mt-3">
          <PartnerScores partners={partners} index={idx} par={hole.par} received={got.slice(1)} onScore={scorePartner} />
        </Card>
      )}

      <Card className="mt-3 space-y-4">
        {hole.par > 3 && (
          <div>
            <div className={cx(head, 'mb-2')}>Fairway (tee shot)</div>
            <Choice<FairwayResult>
              label="Fairway"
              value={hole.fairway}
              onChange={v => update({ fairway: v })}
              options={[{ value: 'left', label: '← Left' }, { value: 'hit', label: 'Hit' }, { value: 'right', label: 'Right →' }, { value: 'short', label: 'Short' }]}
            />
          </div>
        )}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className={cx(head, 'mb-2')}>Green in reg.</div>
            <Choice<'yes' | 'no'>
              label="Green in regulation"
              value={gir == null ? null : gir ? 'yes' : 'no'}
              onChange={v => update({ gir: v == null ? null : v === 'yes' })}
              options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
            />
          </div>
          <div>
            <div className={cx(head, 'mb-2')}>Penalties</div>
            <Choice<'0' | '1' | '2'>
              label="Penalty strokes"
              value={hole.pen == null ? null : hole.pen >= 2 ? '2' : (String(hole.pen) as '0' | '1')}
              onChange={v => update({ pen: v == null ? undefined : Number(v) })}
              options={[{ value: '0', label: '0' }, { value: '1', label: '1' }, { value: '2', label: '2' }]}
            />
          </div>
        </div>
        <p className="text-xs text-silver-500">{hole.gir === null && gir !== null ? 'Green worked out from score and putts. ' : ''}Penalties are already part of your score; noting them shows what they cost.</p>
      </Card>

      <div className="mt-3">
        <ShotTracker key={hole.number} hole={hole} units={units} green={greenCenter(courseHole?.green)} line={courseHole?.line} course={courseHole} onChange={update} />
      </div>

      {/* Stays within thumb reach while scoring */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.06] bg-ink-950/95 px-4 py-3 backdrop-blur md:bottom-0">
        <Button disabled={idx === 0} onClick={() => goto(idx - 1)}>
          <ChevronLeft className="size-4" aria-hidden /> {idx === 0 ? 'Back' : `Hole ${idx}`}
        </Button>
        {isLast ? (
          <Button variant="primary" disabled={saving} onClick={finish}>
            <Check className="size-4" aria-hidden /> {round.status === 'complete' ? 'Save' : 'Finish round'}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => goto(idx + 1)}>
            Hole {idx + 2} <ChevronRight className="size-4" aria-hidden />
          </Button>
        )}
      </div>
      {(!isLast || round.status === 'complete') && (
        <button type="button" onClick={finish} className="mt-2 h-11 w-full text-center text-sm font-medium text-silver-400 underline-offset-4 hover:underline">
          {round.status === 'complete' ? 'Done editing' : 'Finish round now'}
        </button>
      )}

      {edit && <RoundEdit round={round} onClose={() => setEdit(false)} />}
      {board && (
        <Sheet title={gameName(game)} onClose={() => setBoard(false)}>
          <Leaderboard round={round} />
        </Sheet>
      )}
    </>
  )
}
