import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, LocateFixed, MapPinned, Plus, Search } from 'lucide-react'
import { useCourses } from '../hooks/useData'
import { useOnline } from '../hooks/useOnline'
import { coursesByName, coursesNear, courseHoleCount, loadOsmCourse, mappedGreens, type CourseResult } from '../lib/osm'
import { db, putCourse } from '../lib/db'
import type { Course } from '../lib/types'
import { Badge, Button, Notice, SectionTitle, Spinner, inputCls } from './ui'

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((res, rej) => {
    if (!('geolocation' in navigator)) return rej(new Error('This phone does not support GPS in the browser.'))
    navigator.geolocation.getCurrentPosition(res, e => rej(new Error(e.code === e.PERMISSION_DENIED ? 'Location is blocked. Allow location for this site in your phone settings, or search by name.' : 'Could not get your location. Try again outside, or search by name.')), { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 })
  })
}

export function CourseRow({ c, onPick, to }: { c: Course; onPick?: (c: Course) => void; to?: string }) {
  const holes = courseHoleCount(c)
  const greens = mappedGreens(c)
  const inner = (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink-800 text-silver-200">
        <MapPinned className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate font-semibold text-white">{c.name}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-silver-400">
          {holes ? `${holes} holes` : 'Holes not on the map yet'}{c.loops.length > 1 ? ` · ${c.loops.map(l => l.name).join(' / ')}` : ''}
          {greens ? <Badge tone="good">{greens} {greens === 1 ? 'green' : 'greens'} mapped</Badge> : holes > 0 && <Badge>No green data</Badge>}
        </span>
      </span>
      <ChevronRight className="size-4 text-silver-500" aria-hidden />
    </>
  )
  const cls = 'flex w-full items-center gap-3 px-4 py-3 active:bg-white/[0.03]'
  return to ? <Link to={to} className={cls}>{inner}</Link> : <button type="button" className={cls} onClick={() => onPick?.(c)}>{inner}</button>
}

/** Saved courses + find a course (near me / by name) + create your own. */
export default function CoursePicker({ onPick, linkTo }: { onPick?: (c: Course) => void; linkTo?: (c: Course) => string }) {
  const courses = useCourses()
  const online = useOnline()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<CourseResult[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const near = () =>
    run('Finding courses near you', async () => {
      const p = await getPosition()
      setResults(await coursesNear({ lat: p.coords.latitude, lng: p.coords.longitude }))
    })
  const search = () => {
    if (q.trim().length < 3) return setError('Type at least 3 letters of the course name.')
    void run('Searching', async () => setResults(await coursesByName(q.trim())))
  }
  const pick = (r: CourseResult) =>
    run(`Downloading ${r.name}`, async () => {
      const existing = (await db.courses.toArray()).find(c => !c.deleted && c.osm?.type === r.type && c.osm.id === r.id)
      const course = existing ?? (await putCourse(await loadOsmCourse(r)))
      setResults(null)
      onPick?.(course)
    })

  const list = courses ?? []
  return (
    <div>
      {list.length > 0 && (
        <>
          <SectionTitle>My courses</SectionTitle>
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
            {list.map(c => (
              <li key={c.id}>
                <CourseRow c={c} onPick={onPick} to={linkTo?.(c)} />
              </li>
            ))}
          </ul>
        </>
      )}

      <SectionTitle>Find a course</SectionTitle>
      <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-ink-900 p-4">
        <Button className="w-full" onClick={near} disabled={!!busy || !online}>
          <LocateFixed className="size-4" aria-hidden /> Courses near me
        </Button>
        <form
          className="flex gap-2"
          onSubmit={e => {
            e.preventDefault()
            search()
          }}
        >
          <input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder="Course name, e.g. KGPA" aria-label="Course name" enterKeyHint="search" />
          <Button type="submit" className="w-12 shrink-0 px-0" disabled={!!busy || !online} aria-label="Search">
            <Search className="size-5" aria-hidden />
          </Button>
        </form>
        {!online && <Notice>You are offline. Finding new courses needs internet; your saved courses still work.</Notice>}
        {busy && <Spinner label={busy} />}
        {error && <Notice tone="error">{error}</Notice>}
        {results && !busy && (
          results.length ? (
            <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.07]">
              {results.slice(0, 20).map(r => (
                <li key={r.type + r.id}>
                  <button type="button" className="flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-white/[0.03]" onClick={() => void pick(r)}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-white">{r.name}</span>
                      {r.distance != null && <span className="text-xs text-silver-400">{(r.distance / 1000).toFixed(1)} km away</span>}
                    </span>
                    <ChevronRight className="size-4 text-silver-500" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Notice>No golf courses found. Try another name, or create your own course below.</Notice>
          )
        )}
        <p className="text-[11px] leading-relaxed text-silver-500">Course maps come from OpenStreetMap (© OpenStreetMap contributors). Some courses have every green mapped, some only the outline. You can add missing greens yourself on the GPS screen.</p>
      </div>

      <Link to="/courses/new" className="mt-3 flex h-14 items-center gap-3 rounded-2xl border border-dashed border-white/15 px-4 text-silver-200 active:bg-white/[0.03]">
        <Plus className="size-5" aria-hidden /> <span className="font-medium">Create your own course</span>
      </Link>
    </div>
  )
}
