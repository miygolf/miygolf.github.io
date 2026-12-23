import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Crosshair, Download, MapPin, Maximize2, Minimize2, Sun, Undo2, Wind as WindIcon, X } from 'lucide-react'
import { db, mutateCourse, mutateRound, uid } from '../lib/db'
import { activeRound, findCourseHole, openHole, rememberHole } from '../lib/rounds'
import { bearing, distance, distanceToLine, greenCenter, greenDistances, hasGreen, hazardsAhead, nearestHole } from '../lib/geo'
import { COURSE_DETAIL, refreshOsmCourse } from '../lib/osm'
import { formatDistance, fromMetres, unitShort } from '../lib/units'
import type { CourseHole, GreenGeo, LatLng } from '../lib/types'
import { useProfile } from '../hooks/useData'
import { useBag, useClubData } from '../hooks/useBag'
import { useOnline } from '../hooks/useOnline'
import { useWakeLock, wakeLockSupported } from '../hooks/useWakeLock'
import { clubShort, suggestClub } from '../lib/clubs'
import { loadWind, playsLike, saveWind, type Wind } from '../lib/wind'
import { ROUGH, WEAK, exact, useGeolocation } from '../hooks/useGeolocation'
import AddHoles from '../components/AddHoles'
import CaddieMap, { type PlaceMode } from '../components/CaddieMap'
import CoursePicker from '../components/CoursePicker'
import WindSheet from '../components/WindSheet'
import HoleScoring from '../components/HoleScore'
import Sheet from '../components/Sheet'
import { GpsStatus } from '../components/GpsPanel'
import { Button, ButtonLink, Card, Notice, PageHeader, SectionTitle, Spinner, cx } from '../components/ui'

const LAST = 'miy.gpsCourse'
/** Further from the hole than this, the phone is not on it: plan from the tee instead. */
const ON_HOLE = 350
/** How long the last position is still shown (marked as old) when the GPS signal is lost, in seconds. */
const KEEP = 300
/** A shot mark worse than this (metres) would give a wrong distance. */
const MARK = 50
const MAP_PAD = { top: 44, right: 66, bottom: 104, left: 96 }

export default function Gps() {
  const [params, setParams] = useSearchParams()
  const { units } = useProfile()
  const gps = useGeolocation()
  const online = useOnline()
  const roundId = params.get('round')
  const round = useLiveQuery(async () => (roundId ? (await db.rounds.get(roundId)) ?? null : null), [roundId])
  const courseId = round?.courseId ?? params.get('course') ?? null
  const course = useLiveQuery(async () => (courseId ? (await db.courses.get(courseId)) ?? null : null), [courseId])
  const [placeMode, setPlaceMode] = useState<PlaceMode>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [pickFor, setPickFor] = useState<string | null>(null)
  const [target, setTarget] = useState<LatLng | null>(null)
  const [full, setFull] = useState(false)
  const [wind, setWindState] = useState<Wind | null>(loadWind)
  const [windOpen, setWindOpen] = useState(false)
  const [keepOn, setKeepOn] = useWakeLock()
  const [refresh, setRefresh] = useState<{ busy?: boolean; error?: string }>({})
  const [scoring, setScoring] = useState(false)
  const [skipHole, setSkipHole] = useState<number | null>(null)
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
  // With no hole in the address (the GPS tab), a round opens on the hole that is being played.
  const asked = Number(params.get('hole')) || 0
  const holeNo = asked > 0 ? asked : round ? openHole(round) + 1 : 1
  const roundReady = round ? round.id : null
  useEffect(() => {
    if (!roundReady) return
    if (asked > 0) rememberHole(roundReady, holeNo - 1)
    else setParams(p => (p.set('hole', String(holeNo)), p), { replace: true })
  }, [roundReady, asked, holeNo, setParams])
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

  /** The course holes in the order they are being played, for finding the hole the player is on. */
  const order = useMemo((): (CourseHole | undefined)[] => {
    // Nine holes played twice: only the nearest of the two in playing order counts, or they would hide each other.
    if (round) return round.holes.map((h, i) => (round.holes.some((x, j) => j !== i && x.ref === h.ref && x.loop === h.loop && Math.abs(j - sel!.idx) < Math.abs(i - sel!.idx)) ? undefined : findCourseHole(course ?? undefined, h.loop, h.ref)))
    return sel ? (course?.loops.find(l => l.name === sel.loop)?.holes ?? []) : []
  }, [round, course, sel])

  const ch: CourseHole | undefined = sel ? findCourseHole(course ?? undefined, sel.loop, sel.ref) : undefined
  const roundHole = round && sel ? round.holes[sel.idx] : undefined
  const shots = roundHole?.shots ?? []

  /** Fresh and good enough to measure from. */
  const live = exact(gps)

  const goHole = (i: number) => {
    const next = new URLSearchParams(params)
    next.set('hole', String(i + 1))
    setParams(next, { replace: true })
    setPlaceMode(null)
    setTarget(null)
    setPickFor(null)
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

  const standOn = async () => {
    if (!gps.fix) return
    if (gps.fix.accuracy > 15 && !confirm(`GPS is only accurate to ±${Math.round(gps.fix.accuracy)} m right now. Save anyway?`)) return
    await saveGreen({ middle: { lat: gps.fix.lat, lng: gps.fix.lng } })
    setMsg('Green middle saved from your position.')
  }
  const markShot = async () => {
    if (!round || !roundHole || !live || live.accuracy > MARK) return
    const shot = { id: uid(), lat: live.lat, lng: live.lng, accuracy: Math.round(live.accuracy), at: new Date().toISOString(), club: null }
    const i = sel!.idx
    await mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, j) => (j === i ? { ...h, shots: [...(h.shots ?? []), shot] } : h)) }))
    navigator.vibrate?.(30)
    setPickFor(shot.id)
    setTarget(null)
  }
  const setClub = async (shotId: string, club: string) => {
    if (!round) return
    await mutateRound(round.id, r => ({ ...r, holes: r.holes.map(h => ({ ...h, shots: h.shots?.map(x => (x.id === shotId ? { ...x, club } : x)) })) }))
    setPickFor(null)
  }
  const undoShot = async () => {
    if (!round || !roundHole?.shots?.length) return
    const i = sel!.idx
    setPickFor(null)
    await mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, j) => (j === i ? { ...h, shots: (h.shots ?? []).slice(0, -1) } : h)) }))
  }
  const getDetail = async () => {
    if (!course) return
    setRefresh({ busy: true })
    try {
      const fresh = await refreshOsmCourse(course)
      await mutateCourse(course.id, c => ({ ...c, loops: fresh.loops, detail: fresh.detail }))
      setRefresh({})
    } catch (e) {
      setRefresh({ error: e instanceof Error ? e.message : 'Could not update the course map. Please try again.' })
    }
  }

  // Full-screen map: the page behind must not scroll, and Esc closes it.
  useEffect(() => {
    if (!full) return
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false)
    window.addEventListener('keydown', key)
    return () => {
      document.body.style.overflow = before
      window.removeEventListener('keydown', key)
    }
  }, [full])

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
        <AddHoles course={course} />
        <ButtonLink to="/courses" className="mt-4">Choose another course</ButtonLink>
      </>
    )

  const mid = greenCenter(ch?.green)
  const tee = ch?.line?.[0] ?? null
  // When the signal goes quiet the last position stays, marked as old: never a silent jump to the tee.
  const pos = live ?? (gps.fix && gps.stale && gps.age < KEEP && gps.fix.accuracy <= ROUGH ? gps.fix : null)
  const offBy = (p: LatLng | null) => (p ? Math.min(ch?.line ? distanceToLine(p, ch.line) : Infinity, mid ? distance(p, mid) - 250 : Infinity) : Infinity)
  // On a hole with no map at all, the player's position is still worth showing.
  const onHole = !!pos && (offBy(pos) <= ON_HOLE || (!ch?.line && !mid))
  // Too rough to measure from, and the player may well be on the hole: show no yardage instead of a made-up one.
  const rough = !!gps.fix && gps.age < KEEP && gps.fix.accuracy > ROUGH && offBy(gps.fix) - gps.fix.accuracy <= ON_HOLE
  const from: LatLng | null = onHole ? pos : rough ? null : tee
  const end = mid ?? (ch?.line ? ch.line[ch.line.length - 1] : null)
  const back = from ?? tee
  /** Compass direction of play, or null when the map has nothing to work it out from. */
  const up = back && end && distance(back, end) > 5 ? bearing(back, end) : null
  const greenD = from ? greenDistances(from, ch?.green) : { front: null, middle: null, back: null }
  const n = (m: number | null) => (m == null ? '—' : String(Math.round(fromMetres(m, units))))
  const setWind = (w: Wind | null) => {
    saveWind(w)
    setWindState(w)
  }

  // The shot being looked at: to the tapped target, else to the middle of the green.
  const aim = target ?? mid
  const shotLen = from && aim ? distance(from, aim) : null
  const plays = shotLen != null && from && aim ? playsLike(shotLen, wind, bearing(from, aim)) : null
  const windy = plays != null && shotLen != null && Math.abs(fromMetres(plays - shotLen, units)) >= 1
  const suggestion = plays != null && plays > 5 && clubData ? suggestClub(bag, clubData.stats, plays, tee ? distance(from!, tee) < 40 : !shots.length) : null
  const leave = target && mid ? distance(target, mid) : null
  const hazards = from ? hazardsAhead(from, mid, ch?.features, ch?.line) : []
  // Walked to another hole? Offer to switch, never switch by itself.
  const nearest = live ? nearestHole(live, order.map(h => ({ line: h?.line }))) : null
  const switchTo = live && nearest != null && nearest !== sel.idx && nearest !== skipHole && (!ch?.line || distanceToLine(live, ch.line) > 60) ? nearest : null

  const clubName = (id: string | null) => (id ? bag.find(c => c.id === id)?.name ?? id : null)
  const lastShot = shots[shots.length - 1]
  const sinceLast = lastShot && live ? distance(lastShot, live) : null
  const far = pos && !onHole
  const canMark = !!live && live.accuracy <= MARK
  const secs = gps.age < 90 ? `${gps.age} s` : `${Math.round(gps.age / 60)} min`
  const source: [string, string] = !from
    ? [rough ? 'GPS too rough' : 'no position', 'text-warn']
    : !onHole
      ? ['from the tee', 'text-warn']
      : !live
        ? [`${secs} ago`, 'text-warn']
        : live.accuracy > WEAK
          ? [`±${n(live.accuracy)} ${unitShort(units)}`, 'text-warn']
          : ['from you', 'text-good']

  const holeNav = (
    <div className="flex items-center gap-2">
      <button type="button" aria-label="Previous hole" disabled={sel.idx === 0} onClick={() => goHole(sel.idx - 1)} className="grid size-12 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-900 text-silver-100 disabled:opacity-30">
        <ChevronLeft className="size-5" />
      </button>
      <div className="min-w-0 flex-1 text-center">
        <div className="text-xl font-bold leading-tight text-white">{sel.label}</div>
        <div className="truncate text-xs text-silver-400">
          Par {sel.par || '?'}
          {sel.sub && ` · ${sel.sub}`}
          {ch?.handicap ? ` · SI ${ch.handicap}` : ''}
          {tee && mid ? ` · ${n(distance(tee, mid))} ${unitShort(units)}` : ''}
        </div>
      </div>
      <button type="button" aria-label="Next hole" disabled={sel.idx >= sel.count - 1} onClick={() => goHole(sel.idx + 1)} className="grid size-12 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-900 text-silver-100 disabled:opacity-30">
        <ChevronRight className="size-5" />
      </button>
    </div>
  )

  const clubPick = pickFor && (
    <div className="rounded-xl border border-white/10 bg-ink-850 p-3">
      <div className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-silver-400">Club for shot {shots.findIndex(x => x.id === pickFor) + 1}</div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Club">
        {bag.filter(c => c.inBag).map(c => (
          <button key={c.id} type="button" role="radio" aria-checked={shots.find(x => x.id === pickFor)?.club === c.id} aria-label={c.name} onClick={() => void setClub(pickFor, c.id)} className={cx('h-10 min-w-12 rounded-lg border px-2.5 text-sm font-semibold', shots.find(x => x.id === pickFor)?.club === c.id ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-800 text-silver-100')}>
            {clubShort(c)}
          </button>
        ))}
      </div>
      <button type="button" className="mt-2 h-8 text-xs text-silver-400 underline underline-offset-2" onClick={() => setPickFor(null)}>Skip — no club</button>
    </div>
  )

  const markBtn = round && (
    <Button className="w-full !px-2" disabled={!canMark} onClick={markShot}>
      <Crosshair className="size-4" aria-hidden /> Mark shot
    </Button>
  )

  const others = round?.partners?.length ?? 0
  const doneHere = roundHole ? [roundHole.strokes != null || !!roundHole.picked, ...(round!.partners ?? []).map(p => p.strokes[sel.idx] != null || !!p.picked?.includes(sel.idx))].filter(Boolean).length : 0
  const scoreBtn = roundHole && (
    <Button variant="primary" className="w-full !px-2" onClick={() => setScoring(true)}>
      <ClipboardList className="size-4" aria-hidden /> {!doneHere ? `Score hole ${sel.idx + 1}` : others ? `Scores ${doneHere} of ${others + 1}` : `Score: ${roundHole.strokes ?? 'picked up'}`}
    </Button>
  )
  const actions = round && (
    <div className="grid grid-cols-2 gap-2">
      {markBtn}
      {scoreBtn}
    </div>
  )

  const map = (
    <CaddieMap
      hole={ch}
      units={units}
      player={pos}
      old={!live}
      close={onHole}
      from={from}
      target={target}
      onTarget={setTarget}
      shots={shots}
      placeMode={placeMode}
      onPlace={place}
      center={course.center}
      pad={MAP_PAD}
      className={full ? 'min-h-0 flex-1' : 'h-[56dvh] min-h-[340px] rounded-2xl'}
    >
      {/* Green distances */}
      <div className="pointer-events-none absolute left-2 top-2 flex w-[82px] flex-col gap-1.5">
      <div data-panel className="rounded-2xl bg-ink-950/80 py-2 text-center text-white backdrop-blur" aria-live="polite" aria-label="Green distances">
        <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-silver-400">Back</div>
        <div className="tabular text-xl font-bold leading-tight">{n(greenD.back)}</div>
        <div className="my-1 border-y border-white/15 py-1">
          <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-silver-400">Middle</div>
          <div className="tabular text-[34px] font-bold leading-none" data-testid="mid">{n(greenD.middle)}</div>
        </div>
        <div className="tabular text-xl font-bold leading-tight">{n(greenD.front)}</div>
        <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-silver-400">Front</div>
        <div className={cx('mt-1.5 px-1 text-[11px] font-semibold leading-tight', source[1])}>{source[0]}</div>
      </div>

      {/* Wind */}
      {up != null && <button type="button" onClick={() => setWindOpen(true)} aria-label={wind ? 'Change the wind' : 'Set the wind'} className="pointer-events-auto flex h-11 items-center justify-center gap-1.5 rounded-xl bg-ink-950/80 text-xs font-semibold text-white backdrop-blur">
        {wind ? (
          <>
            <ChevronDown className="size-5" style={{ transform: `rotate(${wind.from - up!}deg)` }} aria-hidden /> {Math.round(wind.mph * 1.609)} km/h
          </>
        ) : (
          <>
            <WindIcon className="size-4" aria-hidden /> Wind
          </>
        )}
      </button>}
      </div>

      {/* What the shot is */}
      <div data-panel className="absolute inset-x-2 bottom-5 rounded-2xl bg-ink-950/85 px-3.5 py-2.5 text-white backdrop-blur">
        {placeMode ? (
          <p className="text-center text-sm font-semibold text-warn">Tap the map to place the {placeMode} of the green</p>
        ) : (
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              {shotLen == null ? (
                <p className="text-sm text-silver-300">{from ? 'Tap the map to measure.' : rough ? `GPS is only accurate to ±${Math.round(gps.fix!.accuracy)} m. Wait in the open, or turn on precise location.` : 'Turn on GPS, or show where the green is below.'}</p>
              ) : (
                <>
                  <div className="tabular text-[15px] font-bold leading-tight">
                    {n(shotLen)} {unitShort(units)} {target ? 'to target' : 'to middle'}
                    {leave != null && <span className="font-medium text-silver-300"> · leaves {n(leave)}</span>}
                  </div>
                  <div className="truncate text-xs text-silver-300">
                    {windy && <b className="text-warn">Plays like {n(plays)}{suggestion ? ' · ' : ''}</b>}
                    {suggestion ? `${suggestion.club.name} (your ${formatDistance(suggestion.d, units)})` : !windy && (target ? 'Drag the circle to fine-tune' : 'Tap the map to measure any spot')}
                  </div>
                </>
              )}
            </div>
            {target && (
              <button type="button" aria-label="Clear the target" onClick={() => setTarget(null)} className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10">
                <X className="size-4" />
              </button>
            )}
            <button type="button" aria-label={full ? 'Close full screen' : 'Full screen'} onClick={() => setFull(f => !f)} className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10">
              {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </button>
          </div>
        )}
      </div>
    </CaddieMap>
  )

  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-3">
        {round ? (
          <Link to={`/rounds/${round.id}/play?hole=${sel.idx + 1}`} className="-ml-1 inline-flex h-8 shrink-0 items-center gap-1 text-sm text-silver-400">
            <ChevronLeft className="size-4" aria-hidden /> Scorecard
          </Link>
        ) : (
          <Link to="/courses" className="-ml-1 inline-flex h-8 shrink-0 items-center gap-1 text-sm text-silver-400">
            <ChevronLeft className="size-4" aria-hidden /> Courses
          </Link>
        )}
        <span className="truncate text-sm font-semibold text-silver-300">{course.name}</span>
      </div>

      {!round && course.loops.length > 1 && (
        <div className="mb-3 flex gap-1.5 overflow-x-auto" role="radiogroup" aria-label="Nine">
          {course.loops.map(l => (
            <button key={l.name} type="button" role="radio" aria-checked={l.name === sel.loop} onClick={() => (setTarget(null), setParams({ course: course.id, loop: l.name, hole: '1' }, { replace: true }))} className={cx('h-10 shrink-0 rounded-full border px-4 text-sm font-semibold', l.name === sel.loop ? 'border-white bg-white text-ink-950' : 'border-white/10 text-silver-300')}>
              {l.name}
            </button>
          ))}
        </div>
      )}

      {!full && holeNav}

      {switchTo != null && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-ink-900 py-2 pl-3.5 pr-2 text-sm" role="status">
          <span className="flex-1 text-silver-200">You look to be on <b className="text-white">hole {round ? round.holes[switchTo].number : order[switchTo]?.ref}</b>.</span>
          <Button variant="primary" className="!h-9 !px-3 text-sm" onClick={() => goHole(switchTo)}>Go there</Button>
          <button type="button" aria-label="Stay on this hole" className="grid size-9 place-items-center text-silver-400" onClick={() => setSkipHole(switchTo)}><X className="size-4" /></button>
        </div>
      )}

      {full ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-ink-950 pt-safe" role="dialog" aria-modal="true" aria-label="Full screen map">
          <div className="px-3 py-2">{holeNav}</div>
          {map}
          {round && (
            <div className="space-y-2 px-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] pt-3">
              {clubPick || actions}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3">{map}</div>
      )}

      <div className="mt-3 space-y-2">
        {!full && (clubPick || actions)}
        <GpsStatus status={gps.status} stale={gps.stale} fix={gps.fix} onStart={gps.start} />
        {far && tee && <p className="text-xs text-warn">You are {(distance(pos, mid ?? tee) / 1000).toFixed(1)} km from this hole, so distances are measured from the tee.</p>}
        {ch && !hasGreen(ch.green) && (
          <div className="rounded-2xl border border-white/[0.08] bg-ink-900 p-3.5">
            <p className="text-sm font-medium text-white">Where is this green?</p>
            <p className="mt-0.5 text-xs text-silver-400">Add it once and you get the distance here every time.</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <Button className="!h-11 !px-2 text-sm" onClick={() => (setPlaceMode(placeMode ? null : 'middle'), window.scrollTo({ top: 0, behavior: 'smooth' }))}>{placeMode ? 'Cancel' : 'Tap it on the map'}</Button>
              <Button className="!h-11 !px-2 text-sm" disabled={!live} onClick={standOn}>I’m on the green</Button>
            </div>
          </div>
        )}
      </div>

      {course.osm && (course.detail ?? 0) < COURSE_DETAIL && (
        <Card className="mt-3">
          <p className="font-semibold text-white">Bunkers and water for this course</p>
          <p className="mt-0.5 text-sm text-silver-400">You saved this course before the app could show them. Update it once: your own greens, pars and rounds stay as they are.</p>
          <Button className="mt-3 w-full" disabled={refresh.busy || !online} onClick={getDetail}>
            <Download className="size-4" aria-hidden /> {refresh.busy ? 'Updating…' : online ? 'Update course map' : 'Needs internet'}
          </Button>
          {refresh.error && <div className="mt-3"><Notice tone="error">{refresh.error}</Notice></div>}
        </Card>
      )}

      {hazards.length > 0 && (
        <>
          <SectionTitle>Bunkers and water {onHole ? 'ahead' : 'from the tee'}</SectionTitle>
          <Card className="!p-0">
            <table className="tabular w-full text-sm">
              <thead className="text-[11px] uppercase tracking-[0.1em] text-silver-400">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Hazard</th>
                  <th className="px-2 py-2.5 text-right font-medium">Starts</th>
                  <th className="px-4 py-2.5 text-right font-medium">Past it</th>
                </tr>
              </thead>
              <tbody>
                {hazards.slice(0, 8).map((h, i) => (
                  <tr key={i} className="border-t border-white/[0.06]">
                    <td className="px-4 py-2.5 text-silver-200">
                      <span className={cx('mr-2 inline-block size-2.5 rounded-full', h.kind === 'water' ? 'bg-[#4aa3e0]' : 'bg-[#d9bf7a]')} aria-hidden />
                      {h.kind === 'water' ? 'Water' : 'Bunker'} <span className="text-silver-400">{h.side === 'across' ? 'on the line' : h.side}</span>
                    </td>
                    <td className="px-2 py-2.5 text-right font-semibold text-white">{n(h.reach)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-white">{h.carry == null ? <span className="font-medium text-silver-400">to the green</span> : n(h.carry)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <p className="mt-2 text-xs text-silver-500">In {units} along the line of play, from the course map. “On the line” = straight ahead, so “past it” is your carry. Unmapped hazards are not listed.</p>
        </>
      )}

      {/* Shots */}
      <SectionTitle>Shots on this hole</SectionTitle>
      {round ? (
        <Card className="space-y-3">
          {!canMark ? (
            <p className="text-xs text-silver-400">{gps.fix && !gps.stale ? `Marking needs GPS better than ±${MARK} m. Now: ±${Math.round(gps.fix.accuracy)} m.` : 'Turn on GPS to mark where you hit from.'}</p>
          ) : (
            !shots.length && <p className="text-xs text-silver-400">Tap “Mark shot” under the map where you hit from, then again at your next ball.</p>
          )}
          {sinceLast != null && sinceLast < 1000 && (
            <div className="flex items-baseline justify-between rounded-xl bg-ink-850 px-3.5 py-2.5">
              <span className="text-sm text-silver-400">From shot {shots.length} to you</span>
              <span className="tabular text-xl font-bold text-white">{formatDistance(sinceLast, units)}</span>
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
                      <button type="button" onClick={() => setPickFor(s.id)} className={cx('min-h-9 truncate rounded-md px-2 font-medium', s.club ? 'bg-white/[0.08] text-white' : 'border border-dashed border-white/20 text-silver-400')} aria-label={`Shot ${i + 1} club: ${clubName(s.club) ?? 'none'}. Change`}>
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

      {/* Settings for this screen */}
      {wakeLockSupported && (
        <label className="mt-4 flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-ink-900 px-4 py-3">
          <Sun className="size-5 shrink-0 text-silver-300" aria-hidden />
          <span className="flex-1">
            <span className="block text-sm font-medium text-white">Keep the screen on</span>
            <span className="block text-xs text-silver-400">While this page is open. Uses more battery.</span>
          </span>
          <input type="checkbox" className="size-6 accent-white" checked={keepOn} onChange={e => setKeepOn(e.target.checked)} />
        </label>
      )}

      {/* Green location editing */}
      <details className="group mt-3 rounded-2xl border border-white/[0.08] bg-ink-900" >
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3.5 font-medium text-white">
          Green location <ChevronDown className="size-5 text-silver-400 transition group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-3 border-t border-white/[0.06] p-4">
          <p className="text-sm text-silver-400">
            {ch?.green?.polygon ? 'This green comes from OpenStreetMap. You can set your own front, middle or back if it looks wrong.' : ch?.green ? 'You set this green yourself.' : 'No green location yet. Add it so the app can show distances.'}
          </p>
          <Button
            className="w-full"
            disabled={!live}
            onClick={standOn}
          >
            <MapPin className="size-4" aria-hidden /> I’m in the middle of the green — save
          </Button>
          <div className="grid grid-cols-3 gap-2">
            {(['front', 'middle', 'back'] as const).map(k => (
              <Button
                key={k}
                className={cx('h-11 px-2 text-sm capitalize', placeMode === k && 'border-warn text-warn')}
                onClick={() => {
                  setPlaceMode(placeMode === k ? null : k)
                  if (placeMode !== k) window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
                aria-pressed={placeMode === k}
              >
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
        </div>
      </details>

      {scoring && round && roundHole && (
        <Sheet title={`Hole ${sel.idx + 1} · Par ${roundHole.par}`} onClose={() => setScoring(false)}>
          <HoleScoring round={round} idx={sel.idx} />
          <div className="mt-4 grid grid-cols-2 gap-3">
            <ButtonLink to={`/rounds/${round.id}/play?hole=${sel.idx + 1}`}>Full card</ButtonLink>
            <Button variant="primary" onClick={() => (setScoring(false), sel.idx < sel.count - 1 && goHole(sel.idx + 1))}>
              {sel.idx < sel.count - 1 ? `Hole ${sel.idx + 2}` : 'Done'} <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </Sheet>
      )}
      {windOpen && up != null && <WindSheet wind={wind} up={up} onSave={setWind} onClose={() => setWindOpen(false)} />}
    </>
  )
}
