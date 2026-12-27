import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Check, Crosshair, Download, Flag, MapPin, Maximize2, Minimize2, Sun, Undo2, Wind as WindIcon, X } from 'lucide-react'
import { db, mutateCourse, mutateRound } from '../lib/db'
import { activeRound, findCourseHole, openHole, otherHole, playingOrder, rememberHole, saveGreen as keepGreen } from '../lib/rounds'
import { loadPin, savePin } from '../lib/pins'
import { bearing, distance, distanceToLine, greenCenter, greenDistances, hasGreen, hazardsAhead, nearestHole } from '../lib/geo'
import { COURSE_DETAIL, refreshOsmCourse } from '../lib/osm'
import { formatDistance, fromMetres, unitShort } from '../lib/units'
import { holeOut, moveShot, movePin, placeShot, relie, sendShots, shotAt, shotsOf, TAP_ACC, toPlace, withShots } from '../lib/shots'
import { showDist } from '../lib/shotwords'
import { fromGreenUnit, lieName, trackStrokes } from '../lib/sg'
import type { CourseHole, GreenGeo, HoleScore, LatLng, Lie, TrackedShot } from '../lib/types'
import { useProfile } from '../hooks/useData'
import { useBag, useClubData } from '../hooks/useBag'
import { useOnline } from '../hooks/useOnline'
import { useSettle } from '../hooks/useSettle'
import { useWakeLock, wakeLockSupported } from '../hooks/useWakeLock'
import { clubLabel, suggestClub } from '../lib/clubs'
import { loadWind, playsLike, saveWind, type Wind } from '../lib/wind'
import { ROUGH, WEAK, exact, useGeolocation } from '../hooks/useGeolocation'
import AddHoles from '../components/AddHoles'
import HoleHint from '../components/HoleHint'
import CaddieMap, { type PlaceMode } from '../components/CaddieMap'
import CoursePicker from '../components/CoursePicker'
import ShotLog, { MARK } from '../components/ShotLog'
import { ClubRow, LiePicker, PuttChips, likelyClubs } from '../components/ShotFields'
import WindSheet from '../components/WindSheet'
import HoleScoring from '../components/HoleScore'
import Sheet from '../components/Sheet'
import { GpsStatus, LiveDot } from '../components/GpsPanel'
import { Button, ButtonLink, Card, Notice, PageHeader, SectionTitle, Spinner, cx } from '../components/ui'

const LAST = 'miy.gpsCourse'
/** Further from the hole than this, the phone is not on it: plan from the tee instead. */
const ON_HOLE = 350
/** How long the last position is still shown (marked as old) when the GPS signal is lost, in seconds. */
const KEEP = 300
const MAP_PAD = { top: 44, right: 66, bottom: 104, left: 96 }
const PLACE_PAD = { top: 44, right: 66, bottom: 84, left: 30 }
/** Placing shots: the panel keeps its height, so the map does not move between two taps. */
const PANEL = 'min-h-[10.9rem]'

export default function Gps() {
  const [params, setParams] = useSearchParams()
  const { units } = useProfile()
  const online = useOnline()
  const roundId = params.get('round')
  const round = useLiveQuery(async () => (roundId ? (await db.rounds.get(roundId)) ?? null : null), [roundId])
  const courseId = round?.courseId ?? params.get('course') ?? null
  const course = useLiveQuery(async () => (courseId ? (await db.courses.get(courseId)) ?? null : null), [courseId])
  // This page is about where the player is, so it asks by itself. A finished round is looked at from home.
  const gps = useGeolocation(!!course && round?.status !== 'complete')
  const [placeMode, setPlaceMode] = useState<PlaceMode>(null)
  /** Only today's pin is being set, for the distance to it: not the shots of the hole. */
  const [justPin, setJustPin] = useState(false)
  /** Pins set without a round changed: read them again. */
  const [, setPinCount] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  /** The shot that was just added, waiting for its club. */
  const [pickFor, setPickFor] = useState<number | null>(null)
  const [target, setTarget] = useState<LatLng | null>(null)
  const [full, setFull] = useState(false)
  const [wind, setWindState] = useState<Wind | null>(loadWind)
  const [windOpen, setWindOpen] = useState(false)
  const [keepOn, setKeepOn] = useWakeLock()
  const [refresh, setRefresh] = useState<{ busy?: boolean; error?: string }>({})
  const [scoring, setScoring] = useState(false)
  const [offGreen, setOffGreen] = useState(false)
  const [skipHole, setSkipHole] = useState<string | null>(null)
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
    if (round) return playingOrder(round, course ?? undefined, sel!.idx)
    return sel ? (course?.loops.find(l => l.name === sel.loop)?.holes ?? []) : []
  }, [round, course, sel])

  const ch: CourseHole | undefined = sel ? findCourseHole(course ?? undefined, sel.loop, sel.ref) : undefined
  const roundHole = round && sel ? round.holes[sel.idx] : undefined
  const shots = roundHole ? shotsOf(roundHole, ch) : []
  /** The shot the next tap on the map is for, or -1 when all of them have a place and the hole is done. */
  const nextUp = roundHole ? toPlace(roundHole, shots) : -1
  const lastTap = useRef(0)
  // A panel that just came up under the finger does not take the rest of a double tap.
  const settling = useSettle(`${sel?.idx}-${pickFor}`)

  /** Fresh and good enough to measure from. */
  const live = exact(gps)

  const goHole = (i: number, loop?: string) => {
    const next = new URLSearchParams(params)
    next.set('hole', String(i + 1))
    if (loop) next.set('loop', loop)
    setParams(next, { replace: true })
    setPlaceMode(null)
    setTarget(null)
    setPickFor(null)
  }

  const saveGreen = async (patch: Partial<GreenGeo> | null) => {
    if (course && sel) await keepGreen(course, sel.loop, sel.ref, patch, round ?? undefined)
  }
  const putPin = (p: LatLng | null) => {
    if (round) return void patchHole(h => movePin(h, p, ch))
    if (!course || !sel) return
    savePin(course.id, sel.loop, sel.ref, p)
    setPinCount(c => c + 1)
  }
  /** The pin of the day. A slip of the finger beside the green would spoil every distance, so it stays on it. */
  const setPin = (p: LatLng) => {
    const c = greenCenter(ch?.green)
    const off = !!c && distance(c, p) > 40
    setOffGreen(off)
    if (off) return
    putPin(p)
    setPlaceMode(justPin ? null : 'shot')
  }
  const place = async (p: LatLng) => {
    if (!placeMode) return
    if (placeMode === 'shot') {
      setOffGreen(false)
      // The second half of a double tap is not another shot. And once the ball is in the hole, a stray tap changes nothing.
      if (Date.now() - lastTap.current < 350) return
      if (nextUp < 0) return setPickFor(null)
      lastTap.current = Date.now()
      await changeShots((t, h) => placeShot(t, Math.max(0, toPlace(h, t)), { ...p, acc: TAP_ACC, by: 'map' }, h, ch))
      setPickFor(nextUp)
      return
    }
    if (placeMode === 'pin') return setPin(p)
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
  const patchHole = (fn: (h: HoleScore) => Partial<HoleScore>) => {
    if (!round || !sel) return
    const i = sel.idx
    return mutateRound(round.id, r => ({ ...r, holes: r.holes.map((h, j) => (j === i ? { ...h, ...fn(h) } : h)) }))
  }
  const changeShots = (fn: (t: TrackedShot[], h: HoleScore) => TrackedShot[]) => patchHole(h => withShots(h, fn(shotsOf(h, ch), h), ch))
  const markShot = async () => {
    if (!live || live.accuracy > MARK || Date.now() - lastTap.current < 1500) return
    lastTap.current = Date.now()
    const pos = { lat: live.lat, lng: live.lng, acc: Math.round(live.accuracy), by: 'gps' as const }
    await changeShots((t, h) => [...t, shotAt(pos, t.length, h, ch)])
    navigator.vibrate?.(30)
    setPickFor(shots.length)
    setTarget(null)
  }
  const setShot = (i: number, patch: Partial<TrackedShot>, done = false) => {
    void changeShots(t => t.map((s, k) => (k === i ? { ...s, ...patch } : s)))
    if (done) setPickFor(null)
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

  // "Place on the map" on the scorecard opens straight into placing.
  const wantPlace = params.get('place') === '1' && !!roundReady
  useEffect(() => {
    if (!wantPlace) return
    setPlaceMode('shot')
    setFull(true)
    setParams(p => (p.delete('place'), p), { replace: true })
  }, [wantPlace, setParams])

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
  const flag = roundHole ? (roundHole.pin ?? null) : loadPin(course.id, sel.loop, sel.ref)
  const goal = flag ?? mid
  const aim = target ?? goal
  const shotLen = from && aim ? distance(from, aim) : null
  const plays = shotLen != null && from && aim ? playsLike(shotLen, wind, bearing(from, aim)) : null
  const windy = plays != null && shotLen != null && Math.abs(fromMetres(plays - shotLen, units)) >= 1
  const suggestion = plays != null && plays > 5 && clubData ? suggestClub(bag, clubData.stats, plays, tee ? distance(from!, tee) < 40 : !shots.length) : null
  const leave = target && goal ? distance(target, goal) : null
  const hazards = from ? hazardsAhead(from, mid, ch?.features, ch?.line) : []
  // Walked to another hole? Offer to switch, never switch by itself.
  const nearest = otherHole(live, order, sel.idx)
  // Without a round the player may just as well be on another nine of the club.
  const all = !round && nearest == null && live && !(ch?.line && distanceToLine(live, ch.line) <= 60) ? course.loops.flatMap(l => l.holes.map((h, i) => ({ loop: l.name, i, h, line: h.line }))) : []
  const other = live && all.length ? all[nearestHole(live, all) ?? -1] : undefined
  const hint = nearest != null
    ? { key: `${sel.loop}-${nearest}`, loop: undefined, no: round ? round.holes[nearest].number : order[nearest]?.ref, go: () => goHole(nearest) }
    : other && other.loop !== sel.loop
      ? { key: `${other.loop}-${other.i}`, loop: other.loop, no: other.h.ref, go: () => goHole(other.i, other.loop) }
      : null
  const switchTo = hint && hint.key !== skipHole ? hint : null

  const lastShot = shots[shots.length - 1]?.pos
  const sinceLast = lastShot && live ? distance(lastShot, live) : null
  const far = pos && !onHole
  const canMark = !!live && live.accuracy <= MARK
  const secs = gps.age < 90 ? `${gps.age} s` : `${Math.round(gps.age / 60)} min`
  const source: [string, string] = !pos && !rough && gps.status === 'asking'
    ? ['finding you…', 'text-warn']
    : !from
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

  // Anything that keeps the distances from following the player is said above the map, where it is seen.
  const noFix = !pos && gps.status !== 'asking' && round?.status !== 'complete'
  const status = <GpsStatus status={gps.status} stale={gps.stale} fix={gps.fix} onStart={gps.start} />
  const away = far && tee ? distance(pos, goal ?? tee) : null
  const hints = !placeMode && (switchTo || noFix || away != null) && (
    <div className="mt-3">
      {switchTo ? (
        <HoleHint hole={switchTo.no} loop={switchTo.loop} onGo={switchTo.go} onStay={() => setSkipHole(switchTo.key)} />
      ) : noFix ? status : (
        <div className="rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5" role="status">
          <div className="flex items-center gap-2 text-sm text-silver-200">
            <LiveDot on={!!live} />
            <span><b className="tabular text-xl font-bold text-white" data-testid="away">{away! < 10000 ? `${n(away!).replace(/\B(?=(\d{3})+$)/g, ',')} ${unitShort(units)}` : `${(away! / 1000).toFixed(1)} km`}</b> from you to {goal ? 'the pin' : 'the tee'}</span>
          </div>
          <p className="mt-0.5 text-xs text-silver-400">You are not on this hole, so the map measures from the tee. {live ? '' : `Position from ${secs} ago.`}</p>
        </div>
      )}
    </div>
  )

  const setting = placeMode === 'pin' && justPin
  const placing = placeMode === 'shot' || (placeMode === 'pin' && !justPin)
  const strokes = trackStrokes(shots)
  const holeDoneByShots = !!roundHole && roundHole.strokes != null && nextUp < 0
  const last = shots[shots.length - 1]
  const nearHole = !!last && (last.lie === 'G' || (last.dist != null && last.dist < 40))
  // Once a ball is near the green the map closes in, so chips and putts can be told apart.
  const firstNear = placeMode === 'shot' && goal ? shots.find(x => x.pos && (x.lie === 'G' || distance(x.pos, goal) < 45))?.pos : undefined
  const closeUp = goal && placeMode === 'pin' ? [goal, ...(ch?.green?.polygon ?? [])] : firstNear && goal ? [firstNear, goal, ...(ch?.green?.polygon ?? [])] : null
  const stopPlacing = () => {
    setPlaceMode(null)
    setPickFor(null)
  }
  const picked = pickFor != null ? shots[pickFor] : undefined
  const setLie = (lie: Lie) => {
    if (pickFor == null || !picked) return
    void changeShots((t, h) => t.map((s, k) => (k === pickFor ? relie(s, lie, h, ch) : s)))
  }
  /** What is still to be said about the shot just added. */
  const askShot = picked && pickFor != null && (
    <div className={cx('space-y-2 rounded-2xl border border-white/10 bg-ink-850 p-3', placing && PANEL, settling && 'pointer-events-none')} role="group" aria-label={`Shot ${pickFor + 1}`}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
          Shot {pickFor + 1} · {lieName(picked.lie)}{picked.dist != null ? ` · ${showDist(picked, units)}` : ''}
          {picked.lie === 'G' && picked.dist == null && <span className="font-medium text-warn"> · how many {units === 'yards' ? 'feet' : 'metres'}?</span>}
          {picked.guess && <span className="font-medium text-warn"> · right lie?</span>}
        </span>
        <button type="button" onClick={() => (setPickFor(null), void changeShots(t => t.filter((_, i) => i !== pickFor)))} className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-silver-300 active:bg-white/5"><Undo2 className="size-3.5" aria-hidden /> Undo</button>
        {!placing && <button type="button" onClick={() => setPickFor(null)} className="h-9 rounded-lg bg-ink-700 px-3 text-xs font-semibold text-white">Done</button>}
      </div>
      {pickFor > 0 && <LiePicker tee={false} value={picked.guess ? null : picked.lie} onChange={setLie} label={`Shot ${pickFor + 1} lie`} />}
      {picked.lie === 'G' ? (
        picked.dist == null && <PuttChips row units={units} onPick={n => setShot(pickFor, { dist: Math.round(fromGreenUnit(n, units) * 10) / 10, guess: undefined }, !placing)} />
      ) : (
        <div className="overflow-hidden"><ClubRow clubs={likelyClubs(bag, clubData?.stats, picked.dist, pickFor === 0)} value={picked.club} label="Club" onPick={id => setShot(pickFor, { club: id }, !placing && !picked.guess)} /></div>
      )}
    </div>
  )
  /** Placing the shots of a hole by hand: on the course without GPS, or at home afterwards. */
  const placePanel = placing && round && (
    <div className="space-y-2">
      {askShot || (
        <div className={cx(PANEL, 'grid place-content-center rounded-2xl border border-white/10 bg-ink-850 p-3 text-center text-sm text-silver-300')}>
          {placeMode === 'pin' ? 'Tap where the pin was, or drag it. Distances follow it.' : shots.length ? 'Drag a ball to move it. Tap a ball to change it.' : 'Tap where you hit your tee shot from. Then tap each spot you played from, putts too.'}
        </div>
      )}
      <div className="grid grid-cols-[auto_1fr_auto] gap-2">
        <Button className={cx('!h-11 !px-3 text-sm', placeMode === 'pin' && 'border-warn text-warn')} aria-pressed={placeMode === 'pin'} onClick={() => (setOffGreen(false), setPickFor(null), setJustPin(false), setPlaceMode(placeMode === 'pin' ? 'shot' : 'pin'))}><Flag className="size-4" aria-hidden /> Pin</Button>
        {shots.length > 0 && !holeDoneByShots && nearHole ? (
          <Button className="!h-11 !px-2 text-sm" onClick={() => (setPickFor(null), void patchHole(h => holeOut(h, ch)))}><Check className="size-4" aria-hidden /> It went in: score {strokes}</Button>
        ) : sel.idx < sel.count - 1 ? (
          <Button className="!h-11 !px-2 text-sm" onClick={() => (goHole(sel.idx + 1), setPlaceMode('shot'))}>Hole {sel.idx + 2} <ChevronRight className="size-4" aria-hidden /></Button>
        ) : <span />}
        <Button variant="primary" className="!h-11 !px-4 text-sm" onClick={() => (stopPlacing(), setFull(false))}>Done</Button>
      </div>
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
      shots={shots.flatMap((x, i) => (x.pos ? [{ i, lat: x.pos.lat, lng: x.pos.lng, putt: x.lie === 'G', label: x.lie === 'G' ? (x.dist == null ? 'Putt' : showDist(x, units)) : x.club ? clubLabel(bag, x.club) : undefined }] : []))}
      holedAt={holeDoneByShots && goal ? goal : null}
      pin={flag}
      picked={placing ? pickFor : null}
      onShotMove={placing ? (i, p) => (setPickFor(i), void changeShots((t, h) => moveShot(t, i, { ...p, acc: TAP_ACC, by: 'map' }, h, ch))) : undefined}
      onShotTap={round ? i => setPickFor(i) : undefined}
      onPinMove={(placing || setting) && goal ? setPin : undefined}
      onLocate={gps.status === 'unsupported' || gps.status === 'insecure' ? undefined : gps.start}
      focus={closeUp}
      placeMode={placeMode}
      onPlace={place}
      center={course.center}
      pad={placing ? PLACE_PAD : MAP_PAD}
      className={full ? 'min-h-0 flex-1' : 'h-[56dvh] min-h-[340px] rounded-2xl'}
    >
      {/* Green distances */}
      {!placing && <div className="pointer-events-none absolute left-2 top-2 flex w-[82px] flex-col gap-1.5">
      <div data-panel className="rounded-2xl bg-ink-950/80 py-2 text-center text-white backdrop-blur" aria-live="polite" aria-label={flag ? 'Distances to the pin and the green' : 'Distances to the green. The pin is taken in the middle.'}>
        <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-silver-400">Back</div>
        <div className="tabular text-xl font-bold leading-tight">{n(greenD.back)}</div>
        <div className="my-1 border-y border-white/15 py-1">
          <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-silver-400">{flag ? 'Pin' : 'Pin (mid)'}</div>
          <div className="tabular text-[34px] font-bold leading-none" data-testid="mid">{n(flag && from ? distance(from, flag) : greenD.middle)}</div>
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
      </div>}

      {/* What the shot is */}
      <div data-panel className="absolute inset-x-2 bottom-5 rounded-2xl bg-ink-950/85 px-3.5 py-2.5 text-white backdrop-blur">
        {setting ? (
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-sm font-semibold text-warn">{offGreen ? 'The pin has to be on the green' : 'Tap where the pin is today'}</p>
            {flag && <button type="button" onClick={() => (putPin(null), setOffGreen(false), setPlaceMode(null))} className="h-10 rounded-xl bg-white/10 px-3 text-xs font-semibold">Use middle</button>}
            <button type="button" onClick={() => (setOffGreen(false), setPlaceMode(null))} className="h-10 rounded-xl bg-white/10 px-3 text-xs font-semibold">Cancel</button>
          </div>
        ) : placeMode ? (
          <p className="text-center text-sm font-semibold text-warn">{placeMode === 'shot' && holeDoneByShots ? `Hole done: ${strokes}. Drag a ball or the pin to change it.` : placeMode === 'shot' && !offGreen ? `Tap where you played shot ${nextUp + 1} from` : placeMode === 'pin' || offGreen ? (offGreen ? 'The pin has to be on the green' : 'Tap where the pin was') : `Tap the map to place the ${placeMode} of the green`}</p>
        ) : (
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              {shotLen == null ? (
                <p className="text-sm text-silver-300">{from ? 'Tap the map to measure.' : rough ? `GPS is only accurate to ±${Math.round(gps.fix!.accuracy)} m. Wait in the open, or turn on precise location.` : 'Turn on GPS, or show where the green is below.'}</p>
              ) : (
                <>
                  <div className={cx('tabular font-bold leading-tight', target ? 'text-[15px]' : 'flex items-center gap-1.5 whitespace-nowrap text-[15px]')}>
                    {!target && onHole && <LiveDot on={!!live} />}
                    {n(shotLen)} {unitShort(units)} {target ? 'to target' : onHole ? 'to the pin' : 'tee to pin'}
                    {leave != null && <span className="font-medium text-silver-300"> · leaves {n(leave)}</span>}
                  </div>
                  <div className="truncate text-xs text-silver-300">
                    {windy && <b className="text-warn">Plays like {n(plays)}{suggestion ? ' · ' : ''}</b>}
                    {suggestion ? `${suggestion.club.name} (your ${formatDistance(suggestion.d, units)})` : !windy && (target ? 'Drag the circle to fine-tune' : 'Tap the map to measure')}
                  </div>
                </>
              )}
            </div>
            {mid && !target && (
              <button type="button" onClick={() => (setOffGreen(false), setPickFor(null), setJustPin(true), setPlaceMode('pin'))} className="h-10 shrink-0 rounded-xl bg-white/10 px-3 text-xs font-semibold">{flag ? 'Move pin' : 'Set pin'}</button>
            )}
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

      {!full && hints}

      {full ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-ink-950 pt-safe" role="dialog" aria-modal="true" aria-label="Full screen map">
          <div className="px-3 py-2">{holeNav}{hints}</div>
          {map}
          {round && (
            <div className="space-y-2 px-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] pt-3">
              {placePanel || askShot || actions}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3">{map}</div>
      )}

      <div className="mt-3 space-y-2">
        {!full && (placePanel || askShot || actions)}
        {(!noFix || !!placeMode) && status}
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
      {round && roundHole ? (
        <Card className="space-y-3 !p-3">
          {sinceLast != null && sinceLast < 1000 && !holeDoneByShots && (
            <div className="flex items-baseline justify-between rounded-xl bg-ink-800 px-3.5 py-2.5">
              <span className="text-sm text-silver-400">From shot {shots.length} to you</span>
              <span className="tabular text-xl font-bold text-white">{formatDistance(sinceLast, units)}</span>
            </div>
          )}
          {!canMark && !shots.length && <p className="text-xs text-silver-400">{gps.fix && !gps.stale ? `Marking needs GPS better than ±${MARK} m. Now: ±${Math.round(gps.fix.accuracy)} m.` : 'Turn on GPS to mark where you hit from, or place the shots on the map.'}</p>}
          <ShotLog key={sel.idx} bare hole={roundHole} units={units} bag={bag} stats={clubData?.stats} course={ch} live={live} onChange={fn => void patchHole(fn)} onSend={(i, to) => void mutateRound(round.id, r => sendShots(r, sel.idx, i, to, course)).then(() => goHole(to))} holes={round.holes.flatMap((h, i) => (i === sel.idx ? [] : [{ idx: i, number: h.number }]))} replay={`/rounds/${round.id}/shots?hole=${sel.idx + 1}`} mapLink={`/gps?round=${round.id}&hole=${sel.idx + 1}&place=1`} />
        </Card>
      ) : (
        <Card className="flex items-center justify-between gap-3">
          <p className="text-sm text-silver-400">Start a round on this course to log your shots.</p>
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
