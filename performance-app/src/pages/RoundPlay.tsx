import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronLeft, ChevronRight, MapPin, Minus, Plus, Trophy, Settings2, Sun } from 'lucide-react'
import { db, mutateCourse, mutateRound } from '../lib/db'
import { findCourseHole, openHole, otherHole, playingOrder, rememberHole, saveGreen, toNine, withStrokeIndex } from '../lib/rounds'
import { sendShots } from '../lib/shots'
import { fmt, holeDone, holeGir, roundTotals } from '../lib/stats'
import { gameName, standing } from '../lib/games'
import { holeHistory } from '../lib/insights'
import type { FairwayResult, HoleScore } from '../lib/types'
import { useProfile, useRounds } from '../hooks/useData'
import { useBag, useClubData } from '../hooks/useBag'
import { useShotMode } from '../hooks/useShotMode'
import { useWakeLock, wakeLockSupported } from '../hooks/useWakeLock'
import { exact, useGeolocation } from '../hooks/useGeolocation'
import ClashCard from '../components/ClashCard'
import HoleHint from '../components/HoleHint'
import ShotLog from '../components/ShotLog'
import HoleScoring, { strokesOn } from '../components/HoleScore'
import FinishSheet, { readyToFinish } from '../components/FinishSheet'
import Leaderboard from '../components/Leaderboard'
import RoundEdit from '../components/RoundEdit'
import Sheet from '../components/Sheet'
import { distance, greenDistances } from '../lib/geo'
import { fromMetres, unitShort } from '../lib/units'
import { Button, ButtonLink, Card, EmptyState, Segmented, Spinner, cx } from '../components/ui'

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
  const bag = useBag()
  const clubData = useClubData()
  const [mode, setMode] = useShotMode()
  const [keepOn, setKeepOn] = useWakeLock()
  const chips = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState(false)
  const [sheet, setSheet] = useState<'board' | 'edit' | 'finish' | null>(null)
  const [skipHole, setSkipHole] = useState<number | null>(null)
  const round = saved && withStrokeIndex(saved, course)

  const idxParam = params.get('hole')
  const idx = round ? Math.min(round.holes.length - 1, Math.max(0, idxParam ? (Number(idxParam) || 1) - 1 : openHole(round))) : 0

  // Open on the hole that was on screen last, or the next one to score, then stay on it while scoring.
  const ready = !!round
  useEffect(() => {
    if (ready && !idxParam) setParams({ hole: String(idx + 1) }, { replace: true })
    if (ready && idxParam) rememberHole(id, idx)
  }, [ready, id, idxParam, idx, setParams])

  // "Change these shots" and "Add shots" open the card with every shot showing.
  const wantShots = params.get('shots') === '1'
  useEffect(() => {
    if (!wantShots) return
    setMode('shots')
    setParams(p => (p.delete('shots'), p), { replace: true })
  }, [wantShots, setMode, setParams])

  useEffect(() => {
    chips.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [idx, ready])

  if (round === undefined) return <Spinner />
  if (round === null || round.deleted) return <EmptyState icon={<MapPin className="size-5" />} title="Round not found" body="It may have been deleted." action={<ButtonLink to="/scorecard">Scorecard</ButtonLink>} />

  const hole = round.holes[idx]
  const courseHole = findCourseHole(course ?? undefined, hole.loop, hole.ref)
  const t = roundTotals(round)
  const goto = (i: number) => {
    setSheet(null)
    setParams({ hole: String(i + 1) }, { replace: true })
    window.scrollTo({ top: 0 })
  }
  // Each change is worked out from the latest saved hole, so fast taps all count.
  const update = (patch: Partial<HoleScore> | ((h: HoleScore) => Partial<HoleScore>)) =>
    void mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, i) => (i === idx ? { ...h, ...(typeof patch === 'function' ? patch(h) : patch) } : h)) }))
  const gir = holeGir(hole)
  const isLast = idx === round.holes.length - 1
  const parToCourse = (par: number) => course && void mutateCourse(course.id, c => ({ ...c, loops: c.loops.map(l => (l.name !== hole.loop ? l : { ...l, holes: l.holes.map(h => (h.ref === hole.ref ? { ...h, par } : h)) })) }))
  /** The player checked a par the map did not have: keep it for this round and for the course. */
  const checkPar = (par: number) => {
    void mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, i) => (i === idx || (h.guess && hole.ref != null && h.ref === hole.ref && h.loop === hole.loop) ? { ...h, par, guess: undefined } : h)) }))
    if (courseHole && !courseHole.par) parToCourse(par)
  }

  const partners = round.partners ?? []
  const game = round.game ?? 'stroke'
  const got = strokesOn(round, idx)[0]
  const lead = standing(round)
  const past = round.courseId && rounds && hole.ref != null ? holeHistory(rounds.filter(r => r.id !== round.id && !r.sample), round.courseId).get(`${hole.loop ?? 'Main'}#${hole.ref}`) : undefined
  // Someone in the flight still has nothing on a hole that others have finished.
  const missing = (i: number) => {
    const done = [holeDone(round.holes[i]), ...partners.map(p => p.strokes[i] != null || !!p.picked?.includes(i))]
    return done.includes(true) && done.includes(false)
  }

  // Green distances only from a position that can be trusted; the map page explains the rest.
  const live = exact(gps)
  const far = live && greenDistances(live, courseHole?.green)
  const n = (m: number | null) => (m == null ? '–' : Math.round(fromMetres(m, units)))
  const near = far && far.middle != null && far.middle < 700 ? far : null
  /** To today's pin when the player has set it, else to the middle of the green. */
  const toPin = near && (hole.pin ? distance(live!, hole.pin) : near.middle)

  // Only while playing: at home afterwards the phone's position says nothing about the hole.
  const playing = round.status !== 'complete'
  const other = playing ? otherHole(live, playingOrder(round, course ?? undefined, idx), idx) : null

  const finish = async (nine?: 0 | 9) => {
    setSaving(true)
    await mutateRound(round.id, r => {
      const next = { ...withStrokeIndex(r, course ?? undefined), status: 'complete' as const }
      return nine == null ? next : toNine(next, nine)
    })
    nav(`/rounds/${round.id}`, { replace: true })
  }
  const shotLog = (bare: boolean) => (
    <ShotLog
      key={hole.number}
      bare={bare}
      hole={hole}
      units={units}
      bag={bag}
      stats={clubData?.stats}
      course={courseHole}
      live={playing ? live : null}
      gps={playing ? gps : undefined}
      onChange={update}
      onGreen={course && courseHole ? p => void saveGreen(course, hole.loop, hole.ref, { middle: p }, round) : undefined}
      onSend={(i, to) => void mutateRound(round.id, r => sendShots(r, idx, i, to, course ?? undefined)).then(() => goto(to))}
      holes={round.holes.flatMap((h, i) => (i === idx ? [] : [{ idx: i, number: h.number }]))}
      replay={`/rounds/${round.id}/shots?hole=${idx + 1}`}
      mapLink={round.courseId ? `/gps?round=${round.id}&hole=${idx + 1}&place=1` : undefined}
    />
  )
  const askFinish = () => (round.status === 'complete' || readyToFinish(round) ? void finish() : setSheet('finish'))

  return (
    <>
      <div className="-mt-3 flex h-9 items-center gap-1">
        <Link to="/scorecard" aria-label="Back to Scorecard" className="-ml-2 grid size-9 shrink-0 place-items-center text-silver-400">
          <ChevronLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-silver-300">{round.courseName}</h1>
        <div className="tabular shrink-0 text-right text-sm" aria-live="polite">
          <span className="text-silver-400">Thru {t.holesPlayed + t.picked} · </span>
          <b className="text-white">{t.holesPlayed ? `${t.strokes} (${fmt.toPar(t.toPar)})` : '–'}</b>
        </div>
        <button type="button" aria-label="Round details" onClick={() => setSheet('edit')} className="-mr-2 grid size-9 shrink-0 place-items-center rounded-lg text-silver-400 active:bg-white/5">
          <Settings2 className="size-[18px]" aria-hidden />
        </button>
      </div>

      {/* Hole chips */}
      <div ref={chips} className="-mx-4 mt-1.5 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Holes">
        {round.holes.map((h, i) => (
          <button
            key={h.number}
            type="button"
            aria-current={i === idx}
            aria-label={`Hole ${h.number}${h.strokes != null ? `, score ${h.strokes}` : h.picked ? ', picked up' : ', no score'}${missing(i) ? ', a score is missing' : ''}`}
            onClick={() => goto(i)}
            className={cx('tabular relative flex h-11 min-w-11 shrink-0 flex-col items-center justify-center rounded-xl border text-sm font-semibold leading-none', i === idx ? 'border-white bg-white text-ink-950' : holeDone(h) ? 'border-white/10 bg-ink-800 text-white' : 'border-white/10 text-silver-400')}
          >
            {h.number}
            <span className={cx('mt-1 text-[10px] font-medium', i === idx ? 'opacity-75' : 'text-silver-400')}>{h.strokes != null ? fmt.toPar(h.strokes - h.par) : h.picked ? 'PU' : '·'}</span>
            {i !== idx && missing(i) && <span className="absolute right-1 top-1 size-2 rounded-full bg-warn" aria-hidden />}
          </button>
        ))}
      </div>

      {other != null && other !== skipHole && <HoleHint className="mt-1.5" hole={round.holes[other].number} onGo={() => goto(other)} onStay={() => setSkipHole(other)} />}

      <ClashCard round={round} className="mt-1.5" />

      {(partners.length > 0 || game !== 'stroke') && (
        <button type="button" onClick={() => setSheet('board')} className="mt-1.5 flex h-10 w-full items-center gap-2.5 rounded-xl border border-white/10 bg-ink-900 px-3 text-left active:bg-ink-800">
          <Trophy className="size-4 shrink-0 text-silver-300" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-sm">
            <span className="text-silver-400">{gameName(game)} · </span>
            <b className="text-white">{lead ?? 'No scores yet'}</b>
          </span>
          <ChevronRight className="size-4 text-silver-500" aria-hidden />
        </button>
      )}

      <Card className="mt-2 !p-3">
        <div className="mb-2.5 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-xl font-bold leading-tight text-white">
              Hole {hole.number} <span className="text-silver-400">·</span> Par {hole.par}
            </div>
            <div className="mt-0.5 text-xs text-silver-400">
              {[hole.loop && hole.loop !== 'Main' && `${hole.loop} ${hole.ref}`, hole.si && `SI ${hole.si}`, past && `avg ${past.average.toFixed(1)}`].filter(Boolean).join(' · ')}
              {got !== 0 && <b className="whitespace-nowrap text-silver-200">{hole.si || past || (hole.loop && hole.loop !== 'Main') ? ' · ' : ''}{got > 0 ? `you get ${got}` : `you give ${-got}`}</b>}
            </div>
          </div>
          {round.courseId && (
            <Link to={`/gps?round=${round.id}&hole=${idx + 1}`} aria-label={near ? `Hole map. ${n(toPin)} ${units} to the ${hole.pin ? 'pin' : 'middle of the green'}` : 'Hole map'} className="flex h-12 shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-ink-850 px-3 text-white active:bg-ink-700">
              <MapPin className="size-5 shrink-0" aria-hidden />
              {near ? (
                <span className="tabular leading-none">
                  <b className="text-lg leading-none" data-testid="pill">{n(toPin)}</b> <span className="text-xs text-silver-400">{unitShort(units)}</span>
                  <span className="mt-0.5 block text-[10px] text-silver-400">{live!.accuracy > 25 ? `±${n(live!.accuracy)}, GPS weak` : near.front == null && near.back == null ? (hole.pin ? 'to the pin' : 'to the middle') : `F ${n(near.front)} · B ${n(near.back)}`}</span>
                </span>
              ) : (
                <b className="text-sm">Map</b>
              )}
            </Link>
          )}
        </div>

        {hole.guess && (
          <div className="mb-3 flex items-center gap-1.5 rounded-xl bg-warn/10 py-1.5 pl-3 pr-1.5" role="group" aria-label="Check the par">
            <span className="min-w-0 flex-1 text-sm font-medium text-silver-100">What is the par?</span>
            {[3, 4, 5].map(p => (
              <button key={p} type="button" aria-label={`This is a par ${p}`} onClick={() => checkPar(p)} className={cx('tabular h-10 w-12 rounded-lg border text-base font-bold', p === hole.par ? 'border-white/40 bg-ink-800 text-white' : 'border-white/10 bg-ink-850 text-silver-200')}>{p}</button>
            ))}
          </div>
        )}

        <div className="mb-3">
          <Segmented label="How to score" value={mode} onChange={setMode} options={[{ value: 'score', label: 'Score only' }, { value: 'shots', label: 'Shot by shot' }]} />
        </div>

        {mode === 'shots' && <div className="mb-4">{shotLog(true)}</div>}
        <HoleScoring round={round} idx={idx} />
      </Card>

      {mode === 'score' && <div className="mt-3">{shotLog(false)}</div>}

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
        <p className="text-xs text-silver-500">{hole.gir === null && gir !== null ? 'Green worked out from score and putts. ' : ''}Penalties are already part of your score; noting them shows what they cost.{hole.holed ? ' Filled in from your shots.' : ''}</p>
      </Card>

      <Card className="mt-3 divide-y divide-white/[0.06] !py-1">
        <div className="flex items-center gap-2 py-2">
          <span className="flex-1 text-sm font-medium text-white">Par of this hole</span>
          <button type="button" className="grid size-11 place-items-center rounded-xl bg-ink-800 text-silver-200 disabled:opacity-30" aria-label="Lower par" disabled={hole.par <= 3} onClick={() => update(h => ({ par: Math.max(3, h.par - 1), guess: undefined }))}><Minus className="size-4" /></button>
          <span className="tabular w-8 text-center text-lg font-bold text-white">{hole.par}</span>
          <button type="button" className="grid size-11 place-items-center rounded-xl bg-ink-800 text-silver-200 disabled:opacity-30" aria-label="Raise par" disabled={hole.par >= 6} onClick={() => update(h => ({ par: Math.min(6, h.par + 1), guess: undefined }))}><Plus className="size-4" /></button>
        </div>
        {courseHole && !hole.guess && courseHole.par !== hole.par && (
          <div className="flex items-center gap-3 py-2 text-sm text-silver-400">
            <span className="flex-1">{courseHole.par ? `The saved course says par ${courseHole.par}.` : 'The saved course has no par here.'}</span>
            <Button className="!h-10 !px-3 text-sm" onClick={() => parToCourse(hole.par)}>Save par {hole.par} there</Button>
          </div>
        )}
        {wakeLockSupported && (
          <label className="flex items-center gap-3 py-2.5">
            <Sun className="size-5 shrink-0 text-silver-300" aria-hidden />
            <span className="flex-1 text-sm font-medium text-white">Keep the screen on<span className="block text-xs font-normal text-silver-400">Uses more battery.</span></span>
            <input type="checkbox" className="size-6 accent-white" checked={keepOn} onChange={e => setKeepOn(e.target.checked)} />
          </label>
        )}
      </Card>

      {/* Stays within thumb reach while scoring */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-4 grid grid-cols-[1fr_1.6fr] gap-3 border-t border-white/[0.06] bg-ink-950/95 px-4 py-2 backdrop-blur md:bottom-0">
        <Button disabled={idx === 0} onClick={() => goto(idx - 1)}>
          <ChevronLeft className="size-4" aria-hidden /> {idx === 0 ? 'Back' : `Hole ${idx}`}
        </Button>
        {isLast ? (
          <Button variant="primary" disabled={saving} onClick={askFinish}>
            <Check className="size-4" aria-hidden /> {round.status === 'complete' ? 'Save' : 'Finish round'}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => goto(idx + 1)}>
            Hole {idx + 2} <ChevronRight className="size-4" aria-hidden />
          </Button>
        )}
      </div>
      {(!isLast || round.status === 'complete') && (
        <button type="button" onClick={askFinish} className="mt-2 h-11 w-full text-center text-sm font-medium text-silver-400 underline-offset-4 hover:underline">
          {round.status === 'complete' ? 'Done editing' : 'Finish round now'}
        </button>
      )}

      {sheet === 'edit' && <RoundEdit round={round} onClose={() => setSheet(null)} />}
      {sheet === 'finish' && <FinishSheet round={round} onClose={() => setSheet(null)} onGo={goto} onFinish={n => void finish(n)} />}
      {sheet === 'board' && (
        <Sheet title={gameName(game)} onClose={() => setSheet(null)}>
          <Leaderboard round={round} />
        </Sheet>
      )}
    </>
  )
}
