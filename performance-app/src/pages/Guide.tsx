import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, LocateFixed, MapPinned, Search } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { cloudConfigured } from '../lib/supabase'
import { useOnline } from '../hooks/useOnline'
import { useProfile } from '../hooks/useData'
import {
  countLookup,
  golfkit,
  golfkitConfigured,
  readCourses,
  readGreenDistances,
  readHazards,
  readMap,
  readScorecard,
  readTees,
  showYards,
  str,
  type GkDistances,
  type GkHazard,
  type GkHole,
  type GkMap,
  type GkResult,
  type GkTee,
} from '../lib/golfkit'
import { Badge, Button, Card, Notice, PageHeader, SectionTitle, Spinner, cx, inputCls } from '../components/ui'

const back = (to: string, label: string) => (
  <Link to={to} className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
    <ChevronLeft className="size-4" aria-hidden /> {label}
  </Link>
)

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((res, rej) => {
    if (!('geolocation' in navigator)) return rej(new Error('This phone does not support GPS in the browser.'))
    navigator.geolocation.getCurrentPosition(res, e => rej(new Error(e.code === e.PERMISSION_DENIED ? 'Location is blocked. Allow location for this site in your browser settings.' : 'Could not get your location. Try again outside.')), { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 })
  })
}

/** GolfKit asks that its name is shown wherever its data is. */
function Attribution({ map }: { map?: boolean }) {
  return (
    <p className="mt-4 text-[11px] leading-relaxed text-silver-500">
      Data by{' '}
      <a href="https://golfkit.dev" target="_blank" rel="noreferrer" className="underline underline-offset-2">
        Grassy
      </a>{' '}
      (GolfKit). Hole data © OpenStreetMap contributors.
      {map && (
        <>
          {' '}
          Map © Mapbox ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline underline-offset-2">
            OpenStreetMap
          </a>{' '}
          ·{' '}
          <a href="https://www.mapbox.com/map-feedback/" target="_blank" rel="noreferrer" className="underline underline-offset-2">
            Improve this map
          </a>
        </>
      )}
    </p>
  )
}

/** Shows whether the guide can be used at all: signed in, and switched on at the server. */
function useReady() {
  const { session, loading } = useAuth()
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    if (!session) return
    let live = true
    void golfkitConfigured().then(v => live && setOn(v))
    return () => {
      live = false
    }
  }, [session])
  if (!cloudConfigured) return { state: 'nocloud' as const }
  if (loading) return { state: 'loading' as const }
  if (!session) return { state: 'signin' as const }
  if (on === null) return { state: 'loading' as const }
  return { state: on ? ('ready' as const) : ('off' as const) }
}

function NotReady({ state }: { state: 'nocloud' | 'signin' | 'off' | 'loading' }) {
  if (state === 'loading') return <Spinner label="Checking" />
  return (
    <Card>
      <p className="text-sm text-silver-300">
        {state === 'nocloud' && 'The course guide needs accounts, which are not switched on in this version.'}
        {state === 'signin' && 'Sign in to NGShot to use the course guide. It looks up live course data, so it needs internet.'}
        {state === 'off' && 'The course guide is not switched on yet. The app owner needs to finish the GolfKit setup.'}
      </p>
      {state === 'signin' && (
        <Link to="/profile" className="mt-3 inline-flex h-11 items-center rounded-xl border border-white/10 bg-ink-800 px-4 text-sm font-semibold text-silver-100">
          Go to Profile
        </Link>
      )}
    </Card>
  )
}

/* ------------------------------ search ------------------------------ */

export function Guide() {
  const ready = useReady()
  const online = useOnline()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<ReturnType<typeof readCourses> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (label: string, fn: () => Promise<GkResult>) => {
    setBusy(label)
    setError(null)
    try {
      setResults(readCourses(await fn()))
    } catch (e) {
      setResults(null)
      setError(errText(e))
    } finally {
      setBusy(null)
    }
  }

  const search = () => {
    if (q.trim().length < 3) return setError('Type at least 3 letters of the course name or town.')
    void run('Searching', () => golfkit('search_courses', { query: q.trim(), limit: 20 }))
  }
  const near = () =>
    void run('Finding courses near you', async () => {
      const p = await getPosition()
      return golfkit('search_courses', { latitude: p.coords.latitude, longitude: p.coords.longitude, radiusKm: 25, limit: 20 })
    })

  return (
    <>
      <PageHeader title="Course guide" subtitle="Scorecards, yardages and hole maps for courses around the world." back={back('/more', 'More')} />
      {ready.state !== 'ready' ? (
        <NotReady state={ready.state} />
      ) : (
        <>
          <Card className="space-y-3">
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
              <input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder="Course name or town" aria-label="Course name or town" enterKeyHint="search" />
              <Button type="submit" className="w-12 shrink-0 px-0" disabled={!!busy || !online} aria-label="Search">
                <Search className="size-5" aria-hidden />
              </Button>
            </form>
            {!online && <Notice>You are offline. The course guide needs internet.</Notice>}
            {busy && <Spinner label={busy} />}
            {error && <Notice tone="error">{error}</Notice>}
          </Card>

          {results && !busy && (
            <>
              <SectionTitle>{results.length ? 'Courses' : 'Nothing found'}</SectionTitle>
              {results.length ? (
                <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-ink-900 shadow-[var(--shadow-card)]">
                  {results.map(c => (
                    <li key={c.id}>
                      <Link to={`/guide/${encodeURIComponent(c.id)}`} className="flex items-center gap-3 px-4 py-3 active:bg-white/[0.03]">
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink-800 text-silver-200">
                          <MapPinned className="size-5" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-white">{c.name}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-silver-400">
                            {[c.place, c.km != null ? `${c.km.toFixed(1)} km away` : null].filter(Boolean).join(' · ')}
                            {c.mapped === true && <Badge tone="good">Hole maps</Badge>}
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-silver-500" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Notice>No courses found. Try another name, or a nearby town.</Notice>
              )}
            </>
          )}
          <p className="mt-4 text-xs text-silver-500">Course guide data is shown live and is not saved on your phone. To play a round, use Scorecard.</p>
          <Attribution />
        </>
      )}
    </>
  )
}

/* ------------------------------ one course ------------------------------ */

function Raw({ r }: { r: GkResult | null }) {
  const [params] = useSearchParams()
  if (!r || !params.has('debug')) return null
  return (
    <details className="mt-2 rounded-xl border border-white/10 p-3 text-xs text-silver-400">
      <summary>Raw data</summary>
      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(r.data, null, 1).slice(0, 6000)}</pre>
    </details>
  )
}

export function GuideCourse() {
  const { courseId = '' } = useParams()
  const ready = useReady()
  const { units } = useProfile()
  const online = useOnline()

  const [info, setInfo] = useState<{ name: string; place: string; holes: number | null } | null>(null)
  const [tees, setTees] = useState<GkTee[] | null>(null)
  const [tee, setTee] = useState<GkTee | null>(null)
  const [card, setCard] = useState<GkHole[] | null>(null)
  const [hole, setHole] = useState(1)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [raw, setRaw] = useState<GkResult | null>(null)

  useEffect(() => {
    if (ready.state !== 'ready') return
    let live = true
    setLoading(true)
    setError(null)
    void (async () => {
      try {
        const [c, t] = await Promise.all([golfkit('get_course', { courseId }), golfkit('list_tees', { courseId })])
        if (!live) return
        const cs = readCourses({ ...c, data: { courses: [c.data.course ?? c.data] } })[0]
        setInfo({ name: cs?.name ?? str(c.data.name) ?? 'Course', place: cs?.place ?? '', holes: cs?.holes ?? null })
        setTees(readTees(t))
        setRaw(t)
      } catch (e) {
        if (live) setError(errText(e))
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [courseId, ready.state])

  const pickTee = async (t: GkTee) => {
    setTee(t)
    setCard(null)
    setBusy(`Loading the ${t.name} scorecard`)
    setError(null)
    try {
      const r = await golfkit('get_tee_scorecard', { courseId, tee: t.name, ...(t.gender ? { gender: t.gender } : {}) })
      const rows = readScorecard(r)
      setRaw(r)
      setCard(rows)
      setHole(rows[0]?.hole ?? 1)
      if (!rows.length) setError('No scorecard on record for this tee.')
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader title={info?.name ?? 'Course'} subtitle={info ? [info.place, info.holes ? `${info.holes} holes` : null].filter(Boolean).join(' · ') : undefined} back={back('/guide', 'Course guide')} />
      {ready.state !== 'ready' ? (
        <NotReady state={ready.state} />
      ) : loading ? (
        <Spinner label="Loading the course" />
      ) : (
        <>
          {error && <Notice tone="error">{error}</Notice>}
          {!online && <Notice>You are offline. The course guide needs internet.</Notice>}

          {tees && (
            <>
              <SectionTitle>Tees</SectionTitle>
              {tees.length ? (
                <div className="flex flex-wrap gap-2">
                  {tees.map(t => (
                    <button
                      key={t.name + (t.gender ?? '')}
                      type="button"
                      onClick={() => void pickTee(t)}
                      disabled={!!busy || !online}
                      aria-pressed={tee === t}
                      className={cx('rounded-xl border px-3.5 py-2 text-left text-sm font-semibold transition disabled:opacity-50', tee === t ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-900 text-silver-100')}
                    >
                      {t.name}
                      {t.gender ? ` (${t.gender})` : ''}
                      <span className={cx('block text-xs font-normal', tee === t ? 'opacity-70' : 'text-silver-500')}>{[t.yards ? `${showYards(t.yards, units)} ${units === 'yards' ? 'yd' : 'm'}` : null, t.par ? `par ${t.par}` : null].filter(Boolean).join(' · ') || 'Tap for scorecard'}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <Notice>No tee sets on record for this course.</Notice>
              )}
            </>
          )}

          {busy && <Spinner label={busy} />}
          {card && card.length > 0 && tee && (
            <>
              <Scorecard rows={card} units={units} hole={hole} onHole={setHole} />
              <HolePanel key={hole} courseId={courseId} hole={hole} tee={tee} />
            </>
          )}
          <Raw r={raw} />
          <Attribution map />
        </>
      )}
    </>
  )
}

function Scorecard({ rows, units, hole, onHole }: { rows: GkHole[]; units: 'yards' | 'metres'; hole: number; onHole: (n: number) => void }) {
  const sum = (f: (h: GkHole) => number | null) => rows.reduce((s, h) => s + (f(h) ?? 0), 0)
  const unit = units === 'yards' ? 'yd' : 'm'
  return (
    <>
      <SectionTitle>Scorecard</SectionTitle>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[20rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-silver-400">
              <th className="px-4 py-2.5 font-medium">Hole</th>
              <th className="px-2 py-2.5 font-medium">Par</th>
              <th className="px-2 py-2.5 font-medium">{unit === 'yd' ? 'Yards' : 'Metres'}</th>
              <th className="px-4 py-2.5 text-right font-medium">Index</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {rows.map(h => (
              <tr key={h.hole} className={cx(h.hole === hole && 'bg-white/[0.05]')}>
                <td className="px-4 py-2">
                  <button type="button" className="font-semibold text-white underline-offset-4 hover:underline" onClick={() => onHole(h.hole)}>
                    {h.hole}
                  </button>
                </td>
                <td className="px-2 py-2">{h.par ?? '—'}</td>
                <td className="tabular px-2 py-2">{showYards(h.yards, units)}</td>
                <td className="px-4 py-2 text-right text-silver-400">{h.index ?? '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-white/10 font-semibold text-white">
              <td className="px-4 py-2.5">Total</td>
              <td className="px-2 py-2.5">{sum(h => h.par) || '—'}</td>
              <td className="tabular px-2 py-2.5">{showYards(sum(h => h.yards) || null, units)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </Card>
      <SectionTitle>Hole</SectionTitle>
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Hole">
        {rows.map(h => (
          <button
            key={h.hole}
            type="button"
            role="tab"
            aria-selected={h.hole === hole}
            onClick={() => onHole(h.hole)}
            className={cx('size-11 shrink-0 rounded-xl border text-sm font-semibold transition', h.hole === hole ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-900 text-silver-200')}
          >
            {h.hole}
          </button>
        ))}
      </div>
    </>
  )
}

/** Live distances (GPS) and the satellite map for one hole. Nothing here is saved. */
function HolePanel({ courseId, hole, tee }: { courseId: string; hole: number; tee: GkTee }) {
  const { units } = useProfile()
  const online = useOnline()
  const [dist, setDist] = useState<{ d: GkDistances; hz: GkHazard[]; acc: number; raw: GkResult } | null>(null)
  const [map, setMap] = useState<{ m: GkMap; raw: GkResult } | null>(null)
  const [busy, setBusy] = useState<'dist' | 'map' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const last = useRef(0)
  const [wait, setWait] = useState(false)
  const [params] = useSearchParams()

  const measure = useCallback(async () => {
    if (Date.now() - last.current < 4000) return
    if (!countLookup()) return setError('You have used today\u2019s distance lookups on this phone. They reset tomorrow.')
    last.current = Date.now()
    setWait(true)
    setTimeout(() => setWait(false), 4000)
    setBusy('dist')
    setError(null)
    try {
      const p = await getPosition()
      const at = { courseId, hole, latitude: p.coords.latitude, longitude: p.coords.longitude }
      const [g, h] = await Promise.all([golfkit('get_green_distances', at, { cache: false }), golfkit('get_hazard_distances', at, { cache: false }).catch(() => null)])
      setDist({ d: readGreenDistances(g), hz: h ? readHazards(h) : [], acc: p.coords.accuracy, raw: g })
    } catch (e) {
      setDist(null)
      setError(errText(e))
    } finally {
      setBusy(null)
    }
  }, [courseId, hole])

  const showMap = async () => {
    setBusy('map')
    setError(null)
    try {
      const r = await golfkit('get_hole_map', { courseId, hole, tee: tee.name, ...(tee.gender ? { gender: tee.gender } : {}) })
      const m = readMap(r)
      if (!m) throw new Error('No map for this hole.')
      setMap({ m, raw: r })
    } catch (e) {
      setMap(null)
      setError(errText(e))
    } finally {
      setBusy(null)
    }
  }

  const u = units === 'yards' ? 'yd' : 'm'
  return (
    <div className="mt-3 space-y-3">
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold text-white">Hole {hole}</h2>
          <Badge>{u === 'yd' ? 'Yards' : 'Metres'}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="primary" onClick={() => void measure()} disabled={!!busy || wait || !online}>
            <LocateFixed className="size-4" aria-hidden /> Distance
          </Button>
          <Button onClick={() => void showMap()} disabled={!!busy || !online}>
            <MapPinned className="size-4" aria-hidden /> Hole map
          </Button>
        </div>
        {busy && <Spinner label={busy === 'dist' ? 'Measuring' : 'Loading the map'} />}
        {error && <Notice tone="error">{error}</Notice>}

        {dist && !busy && (
          <div>
            <div className="grid grid-cols-3 gap-2 text-center" aria-live="polite">
              {(['front', 'center', 'back'] as const).map(k => (
                <div key={k} className={cx('rounded-xl bg-ink-800 py-2.5', k === 'center' && 'ring-1 ring-white/10')}>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-silver-400">{k === 'center' ? 'middle' : k}</div>
                  <div className={cx('tabular font-bold leading-tight text-white', k === 'center' ? 'text-5xl' : 'text-3xl')}>{showYards(dist.d[k], units)}</div>
                  <div className="text-[10px] text-silver-500">{u}</div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-silver-500">GPS accuracy about {Math.round(dist.acc)} m. Tap again to update.</p>
            {dist.hz.length > 0 && (
              <ul className="mt-3 divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] text-sm">
                {dist.hz.slice(0, 8).map((h, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="capitalize text-silver-200">
                      {h.kind}
                      {h.side ? ` · ${h.side}` : ''}
                      {h.penalty ? ` · penalty ${h.penalty}` : ''}
                    </span>
                    <span className="tabular text-silver-100">
                      {h.carry != null ? `carry ${showYards(h.carry, units)}` : ''}
                      {h.carry != null && h.reach != null ? ' · ' : ''}
                      {h.reach != null ? `reach ${showYards(h.reach, units)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {map && !busy && (
          <div>
            <img src={map.m.src} width={map.m.width ?? undefined} height={map.m.height ?? undefined} alt={`Hole ${hole} on satellite imagery`} className="w-full rounded-xl" />
          </div>
        )}
      </Card>
      {params.has('debug') && dist && <Raw r={dist.raw} />}
      {params.has('debug') && map && <Raw r={map.raw} />}
    </div>
  )
}
