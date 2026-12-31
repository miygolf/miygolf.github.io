import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, LocateFixed, Trash2, Undo2 } from 'lucide-react'
import AddHoles from '../components/AddHoles'
import CaddieMap from '../components/CaddieMap'
import { Button, ButtonLink, EmptyState, PageHeader, Spinner, cx } from '../components/ui'
import { useProfile } from '../hooks/useData'
import { exact, useGeolocation } from '../hooks/useGeolocation'
import { addBend, addShape, clearHole, movePoint, nextToDraw, oddLength, outlineGreen, removeBend, removeShape, setGreen, setTee, shapeAt, takeBack } from '../lib/coursemap'
import { db } from '../lib/db'
import { greenCenter, lineLength } from '../lib/geo'
import { drawnHoles } from '../lib/osm'
import { changeMap } from '../lib/rounds'
import type { Course, HoleFeature, LatLng } from '../lib/types'
import { fromMetres, unitShort } from '../lib/units'

type Extra = 'bend' | 'edge' | 'bunker' | 'water'
const EXTRAS: { id: Extra; name: string; say: string }[] = [
  { id: 'bend', name: 'Bend', say: 'Tap where the hole turns' },
  { id: 'edge', name: 'Green edge', say: 'Tap around the edge of the green' },
  { id: 'bunker', name: 'Bunker', say: 'Tap around the bunker' },
  { id: 'water', name: 'Water', say: 'Tap around the water' },
]
const PAD = { top: 40, right: 64, bottom: 40, left: 40 }
/** A position good enough to put a tee or a green with (metres). */
const STAND = 12

/** Puts the holes of a course on the satellite photo by hand: tee, green, next hole. */
export default function CourseDraw() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  const course = useLiveQuery(() => db.courses.get(id).then(c => c ?? null), [id])
  const units = useProfile()?.units ?? 'yards'
  const gps = useGeolocation()
  const [tee, setTeeAt] = useState<LatLng | null>(null)
  const [extra, setExtra] = useState<Extra | null>(null)
  const [pts, setPts] = useState<LatLng[]>([])
  const [picked, setPicked] = useState<number | null>(null)
  const [marked, setMarked] = useState<HoleFeature | null>(null)
  const [history, setHistory] = useState<{ before: Course; after: Course }[]>([])

  // Without a hole in the address: the first one that is not on the map yet.
  const loop = course?.loops.find(l => l.name === params.get('loop')) ?? course?.loops[0]
  const asked = Number(params.get('hole')) || 0
  const ready = !!course && !!loop
  useEffect(() => {
    if (!ready || asked) return
    const last = loop!.holes[loop!.holes.length - 1]
    const to = nextToDraw(course!, loop!.name, last.ref) ?? { loop: loop!.name, ref: loop!.holes[0].ref }
    setParams({ loop: to.loop, hole: String(to.ref) }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, asked])
  const at = Math.max(0, loop?.holes.findIndex(h => h.ref === asked) ?? 0)
  const hole = loop?.holes[at]
  const line = hole?.line && hole.line.length > 1 ? hole.line : undefined
  const key = `${loop?.name}-${hole?.ref}`

  // What the map shows first: the hole, or for a new hole the place where the one before it ended.
  const view = useMemo(() => {
    if (!course || !loop || !hole) return { key, points: [], zoom: 16 }
    if (line) return { key, points: [...line, ...(hole.green?.polygon ?? [])], zoom: 19 }
    const before = [...loop.holes.slice(0, at)].reverse().find(h => greenCenter(h.green) || h.line)
    const near = greenCenter(hole.green) ?? greenCenter(before?.green) ?? before?.line?.[before.line.length - 1]
    if (near) return { key, points: [near], zoom: 17 }
    // Hole 1 opens on the whole course: all its greens when the map has them, else around its middle.
    const greens = course.spare?.greens ?? []
    if (greens.length >= 9) return { key, points: greens.flat(), zoom: 17 }
    const middle = course.center ?? (gps.fix && { lat: gps.fix.lat, lng: gps.fix.lng })
    return { key: `${key}${middle ? '' : '-nowhere'}`, points: middle ? [middle] : [], zoom: 15.4 }
    // Fixed while the hole is drawn, so the photo does not move under the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !course, !!course?.center || !!gps.fix])

  if (course === undefined) return <Spinner />
  if (course === null || course.deleted) return <EmptyState icon={<LocateFixed className="size-5" />} title="Course not found" body="It may have been removed." action={<ButtonLink to="/courses">All courses</ButtonLink>} />

  const leave = () => ((window.history.state as { idx?: number } | null)?.idx ? nav(-1) : nav(`/courses/${course.id}`, { replace: true }))
  if (!loop || !hole)
    return (
      <>
        <PageHeader title="Course map" subtitle={course.name} />
        <AddHoles course={course} />
        <Button className="mt-4" onClick={leave}><ChevronLeft className="size-4" aria-hidden /> Back</Button>
      </>
    )

  const green = greenCenter(hole.green)
  const step: 'tee' | 'green' | null = line && green ? null : line || tee ? 'green' : 'tee'
  const outline = extra && extra !== 'bend' ? extra : null
  const live = exact(gps)
  const calm = () => {
    setExtra(null)
    setPts([])
    setPicked(null)
    setMarked(null)
  }
  const go = (name: string, ref: number) => {
    calm()
    setTeeAt(null)
    setParams({ loop: name, hole: String(ref) }, { replace: true })
  }
  const draw = async (fn: (c: Course) => Course) => {
    const r = await changeMap(course.id, c => fn(c.center ? c : { ...c, ...(view.points[0] || gps.fix ? { center: { lat: (view.points[0] ?? gps.fix!).lat, lng: (view.points[0] ?? gps.fix!).lng } } : {}) }))
    if (r) setHistory(h => [...h.slice(-30), r])
  }
  const put = (p: LatLng) => {
    if (step === 'tee') {
      if (green) return void draw(c => setTee(c, loop.name, hole.ref, p))
      return setTeeAt(p)
    }
    if (step === 'green') {
      setTeeAt(null)
      return void draw(c => setGreen(c, loop.name, hole.ref, p, tee))
    }
    if (extra === 'bend') {
      setExtra(null)
      return void draw(c => addBend(c, loop.name, hole.ref, p))
    }
    if (outline) return setPts(x => [...x, p])
    setPicked(null)
    setMarked(shapeAt(hole, p) ?? null)
  }
  const finish = () => {
    void draw(c => (outline === 'edge' ? outlineGreen(c, loop.name, hole.ref, pts) : addShape(c, loop.name, hole.ref, outline as 'bunker' | 'water', pts)))
    calm()
  }
  const undo = () => {
    if (pts.length) return setPts(x => x.slice(0, -1))
    if (tee) return setTeeAt(null)
    const last = history[history.length - 1]
    if (!last) return
    setHistory(h => h.slice(0, -1))
    calm()
    void changeMap(course.id, c => takeBack(c, last.before, last.after))
  }
  const setPar = (par: number) => void draw(c => ({ ...c, loops: c.loops.map(l => (l.name !== loop.name ? l : { ...l, holes: l.holes.map(h => (h.ref === hole.ref ? { ...h, par } : h)) })) }))

  const total = course.loops.reduce((n, l) => n + l.holes.length, 0)
  const done = drawnHoles(course)
  const next = nextToDraw(course, loop.name, hole.ref)
  const odd = oddLength(line)
  const long = Math.round(fromMetres(lineLength(line) ?? 0, units))
  const here = live && live.accuracy <= STAND ? live : null
  const bendPicked = picked != null && !!line && picked > 0 && picked < line.length - 1
  const say = outline
    ? pts.length < 3 ? `${EXTRAS.find(e => e.id === outline)!.say}${pts.length ? `: ${3 - pts.length} more` : ''}` : 'Keep tapping around it, or tap Finish'
    : extra === 'bend' ? 'Tap where the hole turns'
    : step === 'tee' ? `Tap the tee of hole ${hole.ref}`
    : step === 'green' ? `Now tap the middle of green ${hole.ref}`
    : null
  const others = course.loops.flatMap(l => l.holes.filter(h => h !== hole && h.line && h.line.length > 1 && l.name === loop.name))

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-ink-950 pt-safe" role="dialog" aria-modal="true" aria-label="Draw the course map">
      <div className="flex items-center gap-2 px-3 py-2">
        <button type="button" onClick={leave} className="h-11 shrink-0 rounded-xl border border-white/10 bg-ink-900 px-3.5 text-sm font-semibold text-white">Done</button>
        <div className="min-w-0 flex-1 text-center">
          <div className="truncate text-sm font-semibold text-white">{course.name}</div>
          <div className="text-xs text-silver-400" data-testid="progress">{done} of {total} holes on the map</div>
        </div>
        <button type="button" onClick={undo} disabled={!pts.length && !tee && !history.length} aria-label="Undo" className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-900 text-white disabled:opacity-30"><Undo2 className="size-5" /></button>
      </div>
      {course.loops.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto px-3 pb-2" role="radiogroup" aria-label="Course">
          {course.loops.map(l => (
            <button key={l.name} type="button" role="radio" aria-checked={l === loop} onClick={() => go(l.name, l.holes[0].ref)} className={cx('h-9 shrink-0 rounded-full border px-3.5 text-sm font-semibold', l === loop ? 'border-white bg-white text-ink-950' : 'border-white/10 text-silver-300')}>{l.name}</button>
          ))}
        </div>
      )}
      <CaddieMap
        hole={hole}
        units={units}
        player={live}
        from={null}
        target={null}
        onTarget={() => {}}
        shots={[]}
        placeMode={null}
        onPlace={() => {}}
        onLocate={gps.status === 'unsupported' || gps.status === 'insecure' ? undefined : gps.start}
        center={course.center}
        pad={PAD}
        className="min-h-0 flex-1"
        draw={{
          points: outline ? [] : (line ?? []),
          tee,
          picked,
          onMove: (i, p) => (calm(), void draw(c => movePoint(c, loop.name, hole.ref, i, p))),
          onPick: i => (extra ? undefined : (setMarked(null), setPicked(i))),
          onTap: put,
          shape: pts,
          shapeKind: outline === 'edge' ? 'green' : outline,
          marked: marked?.poly,
          others,
          greens: course.spare?.greens ?? [],
          view,
        }}
      >
        {say && <p className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-4.5rem)] rounded-xl bg-ink-950/85 px-3 py-2 text-sm font-semibold text-warn" role="status">{say}</p>}
      </CaddieMap>
      <div className="space-y-2.5 px-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] pt-3">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Previous hole" disabled={!at} onClick={() => go(loop.name, loop.holes[at - 1].ref)} className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-900 text-silver-100 disabled:opacity-30"><ChevronLeft className="size-5" /></button>
          <div className="min-w-0 flex-1 text-center leading-tight">
            <div className="text-lg font-bold text-white">Hole {hole.ref}</div>
            <div className={cx('tabular text-xs', odd ? 'font-semibold text-warn' : 'text-silver-400')} data-testid="length">{line ? `${long} ${unitShort(units)}${odd === 'short' ? ': very short' : odd === 'long' ? ': very long' : ''}` : 'Not on the map'}</div>
          </div>
          <div role="radiogroup" aria-label={`Par of hole ${hole.ref}`} className="flex gap-1">
            {[3, 4, 5].map(n => (
              <button key={n} type="button" role="radio" aria-checked={hole.par === n} aria-label={`Par ${n}`} onClick={() => setPar(n)} className={cx('h-11 w-10 rounded-xl text-sm font-bold', hole.par === n ? 'bg-white text-ink-950' : 'border border-white/10 bg-ink-900 text-silver-300')}>{n}</button>
            ))}
          </div>
          <button type="button" aria-label="Next hole" disabled={at >= loop.holes.length - 1} onClick={() => go(loop.name, loop.holes[at + 1].ref)} className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-900 text-silver-100 disabled:opacity-30"><ChevronRight className="size-5" /></button>
        </div>
        {/* Always as tall, or the photo would shift under the finger between two taps. */}
        <div className="flex h-[102px] flex-col justify-end gap-2.5">
        {(outline || step || bendPicked || marked) && <p className="flex-1 content-center text-center text-xs text-silver-400">{outline ? 'Zoom in with two fingers for a close fit. Undo takes the last point back.' : step ? 'Move and zoom the photo with your fingers. You can drag the tee and the green later.' : marked ? 'Wrong shape? Remove it and draw it again.' : 'Drag it to move it.'}</p>}
        {outline ? (
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={calm}>Cancel</Button>
            <Button variant="primary" disabled={pts.length < 3} onClick={finish}>Finish</Button>
          </div>
        ) : bendPicked || marked ? (
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={calm}>Keep it</Button>
            <Button variant="danger" onClick={() => (void draw(c => (marked ? removeShape(c, marked) : removeBend(c, loop.name, hole.ref, picked!))), calm())}><Trash2 className="size-4" aria-hidden /> Remove {marked ? (marked.kind === 'water' ? 'water' : 'bunker') : 'bend'}</Button>
          </div>
        ) : step ? (
          live || gps.status === 'asking' ? (
            <Button className="w-full" disabled={!here} onClick={() => here && put({ lat: here.lat, lng: here.lng })}><LocateFixed className="size-4" aria-hidden /> {here ? `I’m standing on it (±${Math.round(here.accuracy)} m)` : live ? `GPS is only ±${Math.round(live.accuracy)} m here` : 'Finding you…'}</Button>
          ) : (
            <Button className="w-full" onClick={gps.start}><LocateFixed className="size-4" aria-hidden /> {gps.status === 'idle' ? 'At the course? Use my position' : 'No position. Try again'}</Button>
          )
        ) : (
          <>
            <div className="grid grid-cols-4 gap-1.5">
              {EXTRAS.map(e => (
                <button key={e.id} type="button" aria-pressed={extra === e.id} onClick={() => (calm(), setExtra(extra === e.id ? null : e.id))} className={cx('h-11 rounded-xl border text-[13px] font-semibold', extra === e.id ? 'border-warn text-warn' : 'border-white/10 bg-ink-900 text-silver-200')}>{e.name}</button>
              ))}
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <Button className="!px-3.5" aria-label={`Draw hole ${hole.ref} again`} onClick={() => (calm(), void draw(c => clearHole(c, loop.name, hole.ref)))}><Trash2 className="size-4" aria-hidden /> Again</Button>
              {next ? <Button variant="primary" onClick={() => go(next.loop, next.ref)}>{next.loop !== loop.name ? `${next.loop} ` : ''}Hole {next.ref} <ChevronRight className="size-4" aria-hidden /></Button> : <Button variant="primary" onClick={leave}>All {total} holes are done</Button>}
            </div>
          </>
        )}
        </div>
      </div>
    </div>
  )
}
