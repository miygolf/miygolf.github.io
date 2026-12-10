import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, Crosshair, MapPin, Undo2, X } from 'lucide-react'
import { db, mutateCourse, mutateRound, uid } from '../lib/db'
import { activeRound, findCourseHole } from '../lib/rounds'
import { distance } from '../lib/geo'
import { formatDistance } from '../lib/units'
import type { CourseHole, GreenGeo, LatLng } from '../lib/types'
import { useProfile } from '../hooks/useData'
import { useBag, useClubData } from '../hooks/useBag'
import { clubShort, suggestClub } from '../lib/clubs'
import { greenCenter } from '../lib/geo'
import { useGeolocation } from '../hooks/useGeolocation'
import HoleMap, { type PlaceMode } from '../components/HoleMap'
import CoursePicker from '../components/CoursePicker'
import { GpsStatus, GreenNumbers } from '../components/GpsPanel'
import { Button, ButtonLink, Card, Notice, PageHeader, SectionTitle, Spinner, cx } from '../components/ui'

const LAST = 'miy.gpsCourse'

export default function Gps() {
  const [params, setParams] = useSearchParams()
  const { units } = useProfile()
  const gps = useGeolocation()
  const roundId = params.get('round')
  const round = useLiveQuery(async () => (roundId ? (await db.rounds.get(roundId)) ?? null : null), [roundId])
  const courseId = round?.courseId ?? params.get('course') ?? null
  const course = useLiveQuery(async () => (courseId ? (await db.courses.get(courseId)) ?? null : null), [courseId])
  const [placeMode, setPlaceMode] = useState<PlaceMode>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [pickFor, setPickFor] = useState<string | null>(null)
  const bag = useBag()
  const clubData = useClubData()

  // No round or course in the address: use the round in play, else the last course used.
  useEffect(() => {
    if (roundId || params.get('course')) return
    void (async () => {
      const r = await activeRound()
      if (r?.courseId) return setParams({ round: r.id }, { replace: true })
      const last = localStorage.getItem(LAST)
      if (last && (await db.courses.get(last))) setParams({ course: last }, { replace: true })
    })()
  }, [roundId, params, setParams])

  useEffect(() => {
    if (course?.id) localStorage.setItem(LAST, course.id)
  }, [course?.id])

  // Where we are: a hole of the round, or a loop + hole of the course.
  const holeNo = Math.max(1, Number(params.get('hole') ?? 1))
  const sel = useMemo(() => {
    if (round) {
      const i = Math.min(round.holes.length, holeNo) - 1
      const h = round.holes[i]
      return { label: `Hole ${h.number}`, sub: h.loop && h.loop !== 'Main' ? `${h.loop} ${h.ref}` : '', par: h.par, loop: h.loop, ref: h.ref, idx: i, count: round.holes.length }
    }
    if (course && course.loops.length) {
      const loopName = params.get('loop') ?? course.loops[0].name
      const loop = course.loops.find(l => l.name === loopName) ?? course.loops[0]
      const i = Math.min(loop.holes.length, holeNo) - 1
      const h = loop.holes[i]
      return { label: `Hole ${h.ref}`, sub: loop.name !== 'Main' ? loop.name : '', par: h.par, loop: loop.name, ref: h.ref, idx: i, count: loop.holes.length }
    }
    return null
  }, [round, course, holeNo, params])

  const ch: CourseHole | undefined = sel ? findCourseHole(course ?? undefined, sel.loop, sel.ref) : undefined
  const roundHole = round && sel ? round.holes[sel.idx] : undefined
  const shots = roundHole?.shots ?? []

  const goHole = (i: number) => {
    const next = new URLSearchParams(params)
    next.set('hole', String(i + 1))
    setParams(next, { replace: true })
    setPlaceMode(null)
  }

  const saveGreen = async (patch: Partial<GreenGeo> | null) => {
    if (!course || !sel) return
    await mutateCourse(course.id, c => ({
      ...c,
      loops: c.loops.map(l =>
        l.name !== sel.loop ? l : { ...l, holes: l.holes.map(h => (h.ref !== sel.ref ? h : { ...h, green: patch === null ? (h.green?.polygon ? { polygon: h.green.polygon } : undefined) : { ...h.green, ...patch } })) },
      ),
    }))
  }

  const place = async (p: LatLng) => {
    if (!placeMode) return
    await saveGreen({ [placeMode]: p })
    setMsg(`Green ${placeMode} saved.`)
    setPlaceMode(null)
  }

  const markShot = async () => {
    if (!round || !roundHole || !gps.fix) return
    const shot = { id: uid(), lat: gps.fix.lat, lng: gps.fix.lng, accuracy: Math.round(gps.fix.accuracy), at: new Date().toISOString(), club: null }
    const i = sel!.idx
    await mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, j) => (j === i ? { ...h, shots: [...(h.shots ?? []), shot] } : h)) }))
    setPickFor(shot.id)
  }
  const setClub = async (shotId: string, club: string) => {
    if (!round) return
    await mutateRound(round.id, r => ({ ...r, holes: r.holes.map(h => ({ ...h, shots: h.shots?.map(x => (x.id === shotId ? { ...x, club } : x)) })) }))
    setPickFor(null)
  }
  const undoShot = async () => {
    if (!round || !roundHole?.shots?.length) return
    const i = sel!.idx
    await mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, j) => (j === i ? { ...h, shots: (h.shots ?? []).slice(0, -1) } : h)) }))
  }

  if (roundId && round === undefined) return <Spinner />
  if (courseId && course === undefined) return <Spinner />

  // Nothing chosen yet.
  if (!course) {
    const quick = round && !round.courseId
    return (
      <>
        <PageHeader title="GPS" subtitle="Pick a course to see green distances." />
        {quick && <Notice>Your round “{round!.courseName}” is a quick round with no course map. Choose a course below to use GPS.</Notice>}
        <CoursePicker onPick={c => setParams({ course: c.id })} />
      </>
    )
  }

  if (!sel)
    return (
      <>
        <PageHeader title={course.name} subtitle="No holes are mapped for this course." />
        <Notice>OpenStreetMap has the course outline but no holes. You can still score a Quick round, or create your own course and add the greens as you play.</Notice>
        <ButtonLink to="/courses" className="mt-4">Choose another course</ButtonLink>
      </>
    )

  const mid = greenCenter(ch?.green)
  const suggestion = mid && gps.fix && !gps.stale && clubData ? suggestClub(bag, clubData.stats, distance(gps.fix, mid)) : null
  const clubName = (id: string | null) => (id ? bag.find(c => c.id === id)?.name ?? id : null)
  const lastShot = shots[shots.length - 1]
  const sinceLast = lastShot && gps.fix && !gps.stale ? distance(lastShot, gps.fix) : null

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        {round ? (
          <Link to={`/rounds/${round.id}/play?hole=${sel.idx + 1}`} className="-ml-1 inline-flex items-center gap-1 text-sm text-silver-400">
            <ChevronLeft className="size-4" aria-hidden /> Scorecard
          </Link>
        ) : (
          <Link to="/courses" className="-ml-1 inline-flex items-center gap-1 text-sm text-silver-400">
            <ChevronLeft className="size-4" aria-hidden /> Courses
          </Link>
        )}
        <span className="truncate text-sm font-semibold text-silver-300">{course.name}</span>
      </div>

      {/* Hole header + navigation */}
      <div className="flex items-center gap-3">
        <button type="button" aria-label="Previous hole" disabled={sel.idx === 0} onClick={() => goHole(sel.idx - 1)} className="grid size-12 place-items-center rounded-xl border border-white/10 bg-ink-900 text-silver-100 disabled:opacity-30">
          <ChevronLeft className="size-5" />
        </button>
        <div className="flex-1 text-center">
          <div className="text-silver text-3xl font-bold leading-tight">{sel.label}</div>
          <div className="text-sm text-silver-400">
            Par {sel.par || '?'}
            {sel.sub && ` · ${sel.sub}`}
            {ch?.handicap ? ` · SI ${ch.handicap}` : ''}
          </div>
        </div>
        <button type="button" aria-label="Next hole" disabled={sel.idx >= sel.count - 1} onClick={() => goHole(sel.idx + 1)} className="grid size-12 place-items-center rounded-xl border border-white/10 bg-ink-900 text-silver-100 disabled:opacity-30">
          <ChevronRight className="size-5" />
        </button>
      </div>

      {!round && course.loops.length > 1 && (
        <div className="mt-3 flex gap-1.5 overflow-x-auto" role="radiogroup" aria-label="Nine">
          {course.loops.map(l => (
            <button key={l.name} type="button" role="radio" aria-checked={l.name === sel.loop} onClick={() => setParams({ course: course.id, loop: l.name, hole: '1' }, { replace: true })} className={cx('h-9 shrink-0 rounded-full border px-3.5 text-sm font-semibold', l.name === sel.loop ? 'border-white bg-white text-ink-950' : 'border-white/10 text-silver-300')}>
              {l.name}
            </button>
          ))}
        </div>
      )}

      <Card className="mt-4 space-y-3">
        <GreenNumbers fix={gps.fix} stale={gps.stale} green={ch?.green} units={units} />
        <GpsStatus status={gps.status} stale={gps.stale} fix={gps.fix} onStart={gps.start} />
        {suggestion && (
          <div className="flex items-baseline justify-between rounded-xl bg-ink-850 px-3.5 py-2.5 text-sm">
            <span className="text-silver-400">Club for the middle</span>
            <span className="text-silver-300">
              <b className="text-white">{suggestion.club.name}</b> · your {formatDistance(suggestion.d, units)}
            </span>
          </div>
        )}
      </Card>

      <div className="mt-3">
        <HoleMap hole={ch} player={gps.fix && !gps.stale ? gps.fix : null} shots={shots} placeMode={placeMode} onPlace={place} center={course.center} />
      </div>

      {/* Shots */}
      <SectionTitle>Shots on this hole</SectionTitle>
      {round ? (
        <Card className="space-y-3">
          <Button variant="primary" className="w-full" disabled={!gps.fix || gps.stale} onClick={markShot}>
            <Crosshair className="size-4" aria-hidden /> Mark shot here
          </Button>
          {(!gps.fix || gps.stale) && <p className="text-xs text-silver-400">Turn on GPS to mark where you hit from.</p>}
          {sinceLast != null && (
            <div className="flex items-baseline justify-between rounded-xl bg-ink-850 px-3.5 py-2.5">
              <span className="text-sm text-silver-400">From shot {shots.length} to you</span>
              <span className="tabular text-xl font-bold text-white">{formatDistance(sinceLast, units)}</span>
            </div>
          )}
          {pickFor && (
            <div className="rounded-xl border border-white/10 bg-ink-850 p-3">
              <div className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-silver-400">Club for shot {shots.findIndex(x => x.id === pickFor) + 1}</div>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Club">
                {bag.filter(c => c.inBag).map(c => (
                  <button key={c.id} type="button" role="radio" aria-checked={shots.find(x => x.id === pickFor)?.club === c.id} aria-label={c.name} onClick={() => void setClub(pickFor, c.id)} className={cx('h-10 min-w-12 rounded-lg border px-2.5 text-sm font-semibold', shots.find(x => x.id === pickFor)?.club === c.id ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-800 text-silver-100')}>
                    {clubShort(c)}
                  </button>
                ))}
              </div>
              <button type="button" className="mt-2 text-xs text-silver-400 underline underline-offset-2" onClick={() => setPickFor(null)}>Skip — no club</button>
            </div>
          )}
          {shots.length > 0 && (
            <ol className="space-y-1.5 text-sm">
              {shots.map((s, i) => {
                const next = shots[i + 1]
                return (
                  <li key={s.id} className="flex items-center justify-between gap-2 text-silver-300">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="inline-grid size-5 shrink-0 place-items-center rounded-full bg-warn text-[11px] font-bold text-ink-950">{i + 1}</span>
                      <button type="button" onClick={() => setPickFor(s.id)} className={cx('truncate rounded-md px-1.5 py-0.5 font-medium', s.club ? 'bg-white/[0.08] text-white' : 'border border-dashed border-white/20 text-silver-400')} aria-label={`Shot ${i + 1} club: ${clubName(s.club) ?? 'none'}. Change`}>
                        {clubName(s.club) ?? 'Add club'}
                      </button>
                      <span className="shrink-0 text-xs text-silver-500">±{s.accuracy} m</span>
                    </span>
                    <span className="tabular shrink-0 font-semibold text-white">{next ? formatDistance(distance(s, next), units) : ''}</span>
                  </li>
                )
              })}
            </ol>
          )}
          {shots.length > 1 && <p className="text-xs text-silver-500">Each distance is from that mark to the next one.</p>}
          {shots.length > 0 && (
            <Button variant="ghost" className="h-10 w-full" onClick={undoShot}>
              <Undo2 className="size-4" aria-hidden /> Remove last shot
            </Button>
          )}
        </Card>
      ) : (
        <Card className="flex items-center justify-between gap-3">
          <p className="text-sm text-silver-400">Start a round on this course to mark your shots.</p>
          <ButtonLink to={`/round/new?course=${course.id}`} variant="primary" className="h-10 shrink-0 px-3.5">Start</ButtonLink>
        </Card>
      )}

      {/* Green location editing */}
      <SectionTitle>Green location</SectionTitle>
      <Card className="space-y-3">
        <p className="text-sm text-silver-400">
          {ch?.green?.polygon ? 'This green comes from OpenStreetMap. You can set your own front, middle or back if it looks wrong.' : ch?.green ? 'You set this green yourself.' : 'No green location yet. Add it so the app can show distances.'}
        </p>
        <Button
          className="w-full"
          disabled={!gps.fix || gps.stale}
          onClick={async () => {
            if (!gps.fix) return
            if (gps.fix.accuracy > 15 && !confirm(`GPS is only accurate to ±${Math.round(gps.fix.accuracy)} m right now. Save anyway?`)) return
            await saveGreen({ middle: { lat: gps.fix.lat, lng: gps.fix.lng } })
            setMsg('Green middle saved from your position.')
          }}
        >
          <MapPin className="size-4" aria-hidden /> I’m in the middle of the green — save
        </Button>
        <div className="grid grid-cols-3 gap-2">
          {(['front', 'middle', 'back'] as const).map(k => (
            <Button key={k} className={cx('h-10 px-2 text-sm capitalize', placeMode === k && 'border-warn text-warn')} onClick={() => setPlaceMode(placeMode === k ? null : k)} aria-pressed={placeMode === k}>
              {placeMode === k ? <X className="size-4" aria-hidden /> : null} {k}
            </Button>
          ))}
        </div>
        <p className="text-xs text-silver-500">Tap Front, Middle or Back, then tap that spot on the map.</p>
        {(ch?.green?.front || ch?.green?.middle || ch?.green?.back) && (
          <Button variant="ghost" className="h-10 w-full" onClick={() => saveGreen(null).then(() => setMsg('Your green points were removed.'))}>
            Remove my green points
          </Button>
        )}
        {msg && <Notice tone="success">{msg}</Notice>}
      </Card>
    </>
  )
}
