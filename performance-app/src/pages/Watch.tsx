import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams, type SetURLSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { ChevronLeft, ChevronRight, ChevronDown, Minus, Plus } from 'lucide-react'
import { db, mutateRound } from '../lib/db'
import { activeRound, checkPar, findCourseHole, finishRound, keepCourse, onlyNine, openHole, openShots, otherHole, planOptions, playingOrder, rememberHole, saveGreen, startRound } from '../lib/rounds'
import { distance, greenDistances } from '../lib/geo'
import { WEAK, getPosition, whereOn } from '../lib/position'
import { noScore, pickUp, scoreName, stepPutts, stepScore } from '../lib/score'
import { fmt, holeDone, roundTotals } from '../lib/stats'
import { blanks } from '../lib/games'
import { loadPin } from '../lib/pins'
import { coursesNear, courseHoleCount, type CourseResult } from '../lib/osm'
import { fromMetres, unitShort } from '../lib/units'
import { giveCode, signInWithPassword, useAuth } from '../lib/auth'
import { cloudConfigured } from '../lib/supabase'
import { syncNow } from '../lib/sync'
import { applyTheme } from '../lib/theme'
import type { Course, HoleScore, Round } from '../lib/types'
import { useCourses, usePendingCount, useProfile } from '../hooks/useData'
import { useGeolocation } from '../hooks/useGeolocation'
import { useOnline } from '../hooks/useOnline'
import { useWakeLock, wakeLockSupported } from '../hooks/useWakeLock'
import './Watch.css'

/** A round started longer ago than this is offered, not opened by itself (hours). */
const TODAY = 12
const logo = import.meta.env.BASE_URL + 'icons/logo.png'
const tick = () => void navigator.vibrate?.(15)
const text = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

type Go = (to: Record<string, string | number | null>, replace?: boolean) => void
const goer = (setParams: SetURLSearchParams): Go => (to, replace = false) =>
  setParams(p => {
    for (const [k, v] of Object.entries(to)) if (v == null) p.delete(k)
      else p.set(k, String(v))
    return p
  }, { replace })

/**
 * NGShot on a watch with its own browser (Galaxy Watch4 and later): the distance, the score, the next hole.
 * It uses the same saved courses, rounds and sync as the phone screens. Everything else stays on the phone.
 */
export default function Watch() {
  const [params, setParams] = useSearchParams()
  const go = useMemo(() => goer(setParams), [setParams])
  const [roundId, courseId, view] = [params.get('round'), params.get('course'), params.get('v')]
  const round = useLiveQuery(async () => (roundId ? (await db.rounds.get(roundId)) ?? null : null), [roundId])
  const cid = round?.courseId ?? courseId
  const course = useLiveQuery(async () => (cid ? (await db.courses.get(cid)) ?? null : null), [cid])
  const sw = useRegisterSW()
  const update = sw.needRefresh[0] ? () => void sw.updateServiceWorker(true) : null

  // A black screen all the way, whatever look the app has.
  useEffect(() => {
    document.documentElement.classList.add('chrome-dark')
    return () => applyTheme()
  }, [])

  // Opened from a bookmark in the middle of a round: straight to the hole.
  const bare = !roundId && !courseId && !view
  const [looked, setLooked] = useState(!bare)
  useEffect(() => {
    if (!bare) return
    void activeRound().then(r => {
      if (r && Date.now() - Date.parse(r.playedAt) < TODAY * 3600_000) go({ round: r.id }, true)
      setLooked(true)
    })
    // Only when the page opens: later the player chooses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  let screen: ReactNode
  if ((roundId && round === undefined) || (cid && course === undefined) || !looked) screen = <List><p role="status">Loading…</p></List>
  else if (view === 'signin') screen = <SignIn onDone={() => go({ v: null })} />
  else if (round && !round.deleted && round.status === 'complete') screen = <Done round={round} go={go} />
  else if ((round && !round.deleted) || (course && !round && !roundId)) screen = <Hole key={round?.id ?? course!.id} round={round && !round.deleted ? round : null} course={course ?? null} params={params} go={go} update={update} />
  else screen = <Start go={go} update={update} picked={params.get('pick')} />
  return (
    <main className="watch chrome-dark">
      <div className="dial">{screen}</div>
    </main>
  )
}

const List = ({ children }: { children: ReactNode }) => <div className="list">{children}</div>
const Pill = ({ children, note, main, onClick, disabled }: { children: ReactNode; note?: ReactNode; main?: boolean; onClick: () => void; disabled?: boolean }) => (
  <button type="button" className={main ? 'pill main' : 'pill'} onClick={onClick} disabled={disabled}>{children}{note && <small>{note}</small>}</button>
)
const thru = (r: Round) => {
  const t = roundTotals(r)
  return t.holesPlayed + t.picked ? `Thru ${t.holesPlayed + t.picked}${t.holesPlayed ? ` · ${t.strokes} (${fmt.toPar(t.toPar)})` : ''}` : 'No scores yet'
}

/** Round in play, saved courses, courses nearby. */
function Start({ go, update, picked }: { go: Go; update: (() => void) | null; picked: string | null }) {
  const active = useLiveQuery(async () => (await activeRound()) ?? null, [])
  const courses = useCourses()
  const online = useOnline()
  const { session, needsCode, ended } = useAuth()
  const [near, setNear] = useState<CourseResult[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError(null)
    await fn().catch(e => setError(text(e)))
    setBusy(null)
  }
  const find = () => run('Looking for courses around you…', async () => {
    const p = await getPosition()
    setNear(await coursesNear({ lat: p.coords.latitude, lng: p.coords.longitude }))
  })
  const course = picked ? courses?.find(c => c.id === picked) : undefined
  if (course) return <Plans course={course} go={go} />
  const signIn = cloudConfigured && (!session || needsCode)
  return (
    <List>
      <img src={logo} alt="" />
      <h1>NGShot</h1>
      {update && <Pill main onClick={update}>Update NGShot</Pill>}
      {active && <Pill main note={thru(active)} onClick={() => go({ round: active.id, v: null, hole: null })}>{active.courseName}</Pill>}
      {error && <p className="warn" role="alert">{error}</p>}
      {busy ? <p role="status">{busy}</p> : near ? (
        <>
          <h2>{near.length ? 'Near you' : 'No golf course found within 25 km'}</h2>
          {near.slice(0, 8).map(r => <Pill key={r.type + r.id} note={`${(r.distance! / 1000).toFixed(1)} km`} onClick={() => void run(`Getting ${r.name}…`, async () => go({ v: 'start', pick: (await keepCourse(r)).id }))}>{r.name}</Pill>)}
        </>
      ) : null}
      {!busy && !!courses?.length && <h2>My courses</h2>}
      {!busy && courses?.map(c => <Pill key={c.id} note={courseHoleCount(c) ? `${courseHoleCount(c)} holes` : 'No holes on the map'} onClick={() => go({ v: 'start', pick: c.id })}>{c.name}</Pill>)}
      {!busy && !near && <Pill disabled={!online} note={online ? undefined : 'Needs internet'} onClick={() => void find()}>Courses near me</Pill>}
      {signIn && <Pill note={needsCode ? 'To finish signing in' : 'Same rounds as on your phone'} onClick={() => go({ v: 'signin' })}>{needsCode ? 'Type your code' : ended ? 'Sign in again' : 'Sign in'}</Pill>}
    </List>
  )
}

/** Which holes, or only the distances. */
function Plans({ course, go }: { course: Course; go: Go }) {
  const [busy, setBusy] = useState(false)
  const plans = [...planOptions(course, 18), ...planOptions(course, 9)]
  return (
    <List>
      <h1>{course.name}</h1>
      <h2>Start a round</h2>
      {plans.map(plan => (
        <Pill
          key={plan.holesCount + plan.label}
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void startRound({ course, plan, holesCount: plan.holesCount }).then(r => go({ round: r.id, v: null, pick: null }))
          }}
        >
          {plan.label}
        </Pill>
      ))}
      {courseHoleCount(course) > 0 && (
        <>
          <h2>No score</h2>
          <Pill onClick={() => go({ course: course.id, v: null, pick: null })}>Distances only</Pill>
        </>
      )}
    </List>
  )
}

function Hole({ round, course, params, go, update }: { round: Round | null; course: Course | null; params: URLSearchParams; go: Go; update: (() => void) | null }) {
  const { units } = useProfile()
  const view = params.get('v')
  const loop = round ? null : (course?.loops.find(l => l.name === params.get('loop') && l.holes.length) ?? course?.loops.find(l => l.holes.length) ?? null)
  const count = round ? round.holes.length : (loop?.holes.length ?? 0)
  const [first] = useState(() => (round ? openHole(round) : 0))
  const idx = Math.max(0, Math.min(count, Number(params.get('hole')) || first + 1) - 1)
  const h: HoleScore | undefined = round?.holes[idx]
  const ch = round ? findCourseHole(course ?? undefined, h!.loop, h!.ref) : loop?.holes[idx]
  const gps = useGeolocation(!!course)
  const [keepOn, setKeepOn] = useWakeLock('ng.watchOn', true)
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (round) rememberHole(round.id, idx)
    setArmed(false)
  }, [round?.id, idx]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 5000)
    return () => clearTimeout(t)
  }, [armed])

  if (!round && !loop) return <List><h1>{course?.name}</h1><p>No holes on the map for this course.</p><Pill onClick={() => go({ course: null, v: 'start' })}>Other courses</Pill></List>

  const hole = (i: number, v: string | null = null) => go({ hole: i + 1, v }, !view)
  const change = (fn: (h: HoleScore) => Partial<HoleScore>) => {
    tick()
    if (round) void mutateRound(round.id, r => ({ ...r, holes: r.holes.map((x, i) => (i === idx ? { ...x, ...fn(x) } : x)) }))
  }
  const no = h?.number ?? ch!.ref
  const par = h?.par ?? ch?.par
  const label = <>Hole {no} <small>{par && !h?.guess ? `Par ${par}` : ''}</small></>
  const last = idx === count - 1
  const nextNo = last ? 0 : (round?.holes[idx + 1].number ?? loop!.holes[idx + 1].ref)

  if (view === 'menu') return <Menu round={round} course={course} idx={idx} loop={loop?.name} go={go} change={change} hole={hole} keepOn={keepOn} setKeepOn={setKeepOn} update={update} />
  if (view === 'finish' && round) return <Finish round={round} course={course} hole={hole} go={go} />

  if (view === 'score' && round && h) {
    const s = h.strokes
    return (
      <>
        <button type="button" className="top" aria-label={`Back to the distances of hole ${no}`} onClick={() => go({ v: null })}><ChevronLeft aria-hidden /> {label}</button>
        {h.guess ? (
          <>
            <div className="say">What is the par?</div>
            <div className="pars">{[3, 4, 5].map(p => <button key={p} type="button" aria-label={`Par ${p}`} onClick={() => (tick(), void checkPar(round, idx, p, course ?? undefined))}>{p}</button>)}</div>
          </>
        ) : (
          <>
            <button type="button" className="step" style={{ left: '5%' }} aria-label="Score minus one" disabled={s != null && s <= 1} onClick={() => change(x => stepScore(x, -1))}><Minus aria-hidden /></button>
            <div className={s == null ? 'score faint' : 'score'} data-testid="score">{s ?? (h.picked ? 'PU' : '–')}</div>
            <button type="button" className="step" style={{ right: '5%' }} aria-label="Score plus one" disabled={s != null && s >= 15} onClick={() => change(x => stepScore(x, 1))}><Plus aria-hidden /></button>
            <div className="name" aria-live="polite">{s != null ? scoreName(s, h.par) : h.picked ? 'Picked up' : 'Score'}</div>
            <div className="putts">
              <button type="button" className="mini" aria-label="One putt less" disabled={h.putts === 0 || !!h.picked} onClick={() => change(x => stepPutts(x, -1))}><Minus aria-hidden /></button>
              <span data-testid="putts">{h.putts == null ? 'Putts' : `${h.putts} putt${h.putts === 1 ? '' : 's'}`}</span>
              <button type="button" className="mini" aria-label="One putt more" disabled={!!h.picked || (h.putts != null && h.putts >= Math.min(6, s ?? 6))} onClick={() => change(x => stepPutts(x, 1))}><Plus aria-hidden /></button>
            </div>
          </>
        )}
        <button type="button" className={holeDone(h) ? 'edge' : 'edge quiet'} onClick={() => (last ? go({ v: 'finish' }) : hole(idx + 1))}>{last ? 'Finish' : `Hole ${nextNo}`}</button>
      </>
    )
  }

  // The distances.
  const { live, pos, onHole, rough, from, mid } = whereOn(gps, ch)
  const n = (m: number | null) => (m == null ? '–' : String(Math.round(fromMetres(m, units))))
  const flag = h ? (h.pin ?? null) : course && loop && ch ? loadPin(course.id, loop.name, ch.ref) : null
  const goal = flag ?? mid
  // Off the course the tee distance is shown, greyed. While the watch is still looking there is no number to be mistaken for a live one.
  const at = onHole || pos ? from : null
  const green = at ? greenDistances(at, ch?.green) : { front: null, middle: null, back: null }
  const main = at && goal ? distance(at, goal) : null
  const away = pos && !onHole && goal ? distance(pos, goal) : null
  const lost = !pos && !rough && gps.status !== 'asking' && gps.status !== 'active'
  const say = !course ? 'No map for this round'
    : lost ? (gps.status === 'denied' ? 'Location is off' : gps.status === 'timeout' || gps.status === 'idle' ? 'No GPS yet' : 'No GPS here')
    : rough ? 'GPS too rough'
    : !pos ? 'Finding you…'
    : away != null ? `You are ${away < 1000 ? `${n(away)} ${unitShort(units)}` : `${(away / 1000).toFixed(away < 100_000 ? 1 : 0)} km`} away`
    : !live ? `${gps.age < 90 ? `${gps.age} s` : `${Math.round(gps.age / 60)} min`} ago`
    : live.accuracy > WEAK ? `±${n(live.accuracy)} ${unitShort(units)}`
    : !goal ? 'No green on the map'
    : `${flag ? 'Pin' : 'Middle'} · ${unitShort(units)}`
  const calm = !!live && onHole && live.accuracy <= WEAK && !!goal
  // Walked on without tapping? Offer the hole, never switch by itself. On the way from the last green to the tee it stays quiet.
  const other = otherHole(live, round ? playingOrder(round, course ?? undefined, idx) : (loop?.holes ?? []), idx)
  const jump = other != null && other !== idx - 1 ? other : null
  const canSave = !!live && live.accuracy <= 15 && !!course && !!ch
  const keep = () => {
    if (!canSave || !course) return
    if (!armed) return setArmed(true)
    tick()
    setArmed(false)
    void saveGreen(course, h?.loop ?? loop?.name, ch!.ref, { middle: { lat: live!.lat, lng: live!.lng } }, round ?? undefined)
  }
  const score = h && (h.strokes != null ? `Score ${h.strokes}` : h.picked ? 'Picked up' : 'Score')
  return (
    <>
      <button type="button" className="top" aria-label={`Hole ${no}. Open the menu`} onClick={() => go({ v: 'menu' })}>{label} <ChevronDown aria-hidden /></button>
      {lost ? <button type="button" className="say warn" onClick={gps.start}>{say} · try again</button> : <div className={calm ? 'say' : 'say warn'} role="status">{say}</div>}
      <button type="button" className="side" style={{ left: 0 }} aria-label="Previous hole" disabled={idx === 0} onClick={() => hole(idx - 1)}><ChevronLeft aria-hidden /></button>
      <div className={away != null || !live ? 'big faint' : 'big'} data-testid="dist" aria-label={main == null ? 'No distance' : `${n(main)} ${units} to the ${flag ? 'pin' : 'middle of the green'}`}>{n(main)}</div>
      <button type="button" className="side" style={{ right: 0 }} aria-label="Next hole" disabled={last} onClick={() => hole(idx + 1)}><ChevronRight aria-hidden /></button>
      <div className={away != null || !live ? 'row faint' : 'row'}>
        {jump != null ? (
          <button type="button" className="pill warn" style={{ minHeight: 'calc(var(--u) * 14)', paddingBlock: 0 }} onClick={() => hole(jump)}>On hole {round ? round.holes[jump].number : loop!.holes[jump].ref}?</button>
        ) : course && ch && !goal ? (
          <button type="button" className="pill" style={{ minHeight: 'calc(var(--u) * 14)', paddingBlock: 0 }} disabled={!canSave} onClick={keep}>{armed ? 'Tap again to save' : 'I’m on the green'}</button>
        ) : course ? (
          <>
            <span>Front<b data-testid="front">{n(green.front)}</b></span>
            <span>Back<b data-testid="back">{n(green.back)}</b></span>
          </>
        ) : null}
      </div>
      {round ? (
        <button type="button" className={h && holeDone(h) ? 'edge quiet' : 'edge'} onClick={() => go({ v: 'score', hole: idx + 1 })}>{score}</button>
      ) : (
        <button type="button" className="edge" onClick={() => (last ? hole(0) : hole(idx + 1))}>Hole {last ? loop!.holes[0].ref : nextNo}</button>
      )}
    </>
  )
}

function Menu({ round, course, idx, loop, go, change, hole, keepOn, setKeepOn, update }: { round: Round | null; course: Course | null; idx: number; loop?: string; go: Go; change: (fn: (h: HoleScore) => Partial<HoleScore>) => void; hole: (i: number) => void; keepOn: boolean; setKeepOn: (on: boolean) => void; update: (() => void) | null }) {
  const h = round?.holes[idx]
  const holes = course?.loops.find(l => l.name === loop)?.holes ?? []
  const act = (fn: (h: HoleScore) => Partial<HoleScore>) => (change(fn), go({ v: null }))
  return (
    <List>
      <h1>{round?.courseName ?? course?.name}</h1>
      {round && <p>{thru(round)}</p>}
      <Pill main onClick={() => go({ v: null })}>Back to hole {h?.number ?? holes[idx]?.ref}</Pill>
      {update && <Pill onClick={update}>Update NGShot</Pill>}
      {!round && (course?.loops.length ?? 0) > 1 && course!.loops.filter(l => l.holes.length && l.name !== loop).map(l => <Pill key={l.name} onClick={() => go({ loop: l.name, hole: 1, v: null })}>{l.name}</Pill>)}
      <h2>Go to hole</h2>
      <div className="cells">
        {(round ? round.holes.map(x => ({ no: x.number, sub: x.strokes ?? (x.picked ? 'PU' : '·') })) : holes.map(x => ({ no: x.ref, sub: x.par ? `Par ${x.par}` : '·' }))).map((x, i) => (
          <button key={i} type="button" className="cell" aria-current={i === idx} aria-label={`Hole ${x.no}`} onClick={() => hole(i)}>{x.no}<small>{x.sub}</small></button>
        ))}
      </div>
      <h2>This hole</h2>
      {h && (holeDone(h) ? <Pill onClick={() => act(noScore)}>Clear the score</Pill> : <Pill onClick={() => act(pickUp)}>Pick up</Pill>)}
      {wakeLockSupported && <Pill note="Uses more battery" onClick={() => setKeepOn(!keepOn)}>Screen stays on: {keepOn ? 'yes' : 'no'}</Pill>}
      {round && <Pill onClick={() => go({ v: 'finish' })}>Finish round</Pill>}
      <Pill onClick={() => go({ round: null, course: null, loop: null, hole: null, v: 'start' })}>Other course</Pill>
      <Account go={go} />
    </List>
  )
}

/** Whether the phone gets what is typed here. */
function Account({ go }: { go: Go }) {
  const { session, needsCode } = useAuth()
  const pending = usePendingCount()
  const online = useOnline()
  if (!cloudConfigured) return null
  if (session && !needsCode) return <p role="status">{!pending ? 'Your phone has everything.' : online ? 'Sending to your phone…' : 'No internet. It is sent to your phone later.'}</p>
  return (
    <>
      <p>Saved on this watch only. Sign in to have it on your phone too.</p>
      <Pill onClick={() => go({ v: 'signin' })}>{needsCode ? 'Type your code' : 'Sign in'}</Pill>
    </>
  )
}

/** Short on purpose. What needs reading and choosing, such as a partner's missing score, is left to the phone. */
function Finish({ round, course, hole, go }: { round: Round; course: Course | null; hole: (i: number, v?: string | null) => void; go: Go }) {
  const [busy, setBusy] = useState(false)
  const nine = onlyNine(round)
  const open = openShots(round)
  const mine = round.holes.flatMap((h, i) => (holeDone(h) ? [] : [i]))
  const flight = blanks(round).some(b => b.id !== 'me')
  const t = roundTotals(round)
  const finish = (n?: 0 | 9) => {
    setBusy(true)
    void finishRound(round.id, course ?? undefined, n).then(() => syncNow())
  }
  return (
    <List>
      <h1>Finish?</h1>
      <div className="total">{t.holesPlayed ? t.strokes : '–'}</div>
      <p>{thru(round)}</p>
      {open.length > 0 || flight ? (
        <p className="warn">{flight ? 'Someone in your flight has no score yet.' : `Hole ${open[0].number} has shots but no score.`} Finish this round on your phone.</p>
      ) : (
        <>
          {nine != null && <Pill main disabled={busy} onClick={() => finish(nine)}>Finish as 9 holes</Pill>}
          {nine == null && mine.length > 0 && <p className="warn">{mine.length === 1 ? `Hole ${round.holes[mine[0]].number} has` : `${mine.length} holes have`} no score, so this round will not count for your handicap.</p>}
          {nine == null && mine.length > 0 && <Pill main onClick={() => hole(mine[0], 'score')}>Score hole {round.holes[mine[0]].number}</Pill>}
          <Pill main={!mine.length} disabled={busy} onClick={() => finish()}>{nine != null ? 'Keep 18 holes' : mine.length ? 'Finish anyway' : 'Finish round'}</Pill>
        </>
      )}
      <Pill onClick={() => go({ v: null })}>Keep playing</Pill>
    </List>
  )
}

function Done({ round, go }: { round: Round; go: Go }) {
  const t = roundTotals(round)
  return (
    <List>
      <h1>{round.courseName}</h1>
      <div className="total" data-testid="total">{t.holesPlayed ? t.strokes : '–'}</div>
      <p>{t.holesPlayed ? `${fmt.toPar(t.toPar)}${t.putts != null ? ` · ${t.putts} putts` : ''}` : 'No scores'}</p>
      <p>Round saved.</p>
      <Account go={go} />
      <Pill main onClick={() => go({ round: null, hole: null, v: 'start' })}>Done</Pill>
    </List>
  )
}

function SignIn({ onDone }: { onDone: () => void }) {
  const { session, needsCode, loading, ended } = useAuth()
  const [email, setEmail] = useState(ended ?? '')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (needsCode) await giveCode(code.replace(/\D/g, ''))
      else await signInWithPassword(email.trim(), password)
    } catch (e) {
      setError(text(e))
    }
    setBusy(false)
  }
  if (loading) return <List><p role="status">Loading…</p></List>
  if (session && !needsCode)
    return (
      <List>
        <h1>Signed in</h1>
        <p>Your rounds and courses come to this watch now, and scores typed here go to your phone.</p>
        <Pill main onClick={onDone}>Continue</Pill>
      </List>
    )
  return (
    <form className="list" noValidate onSubmit={submit}>
      <h1>{needsCode ? 'Your code' : 'Sign in'}</h1>
      <p>{needsCode ? '6 digits from your authenticator app.' : 'Once. The watch remembers it.'}</p>
      {error && <p className="warn" role="alert">{error}</p>}
      {needsCode ? (
        <label>Code<input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} /></label>
      ) : (
        <>
          <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" autoCapitalize="none" /></label>
          <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" /></label>
        </>
      )}
      <button type="submit" className="pill main" disabled={busy || (needsCode ? code.replace(/\D/g, '').length !== 6 : !email.trim() || !password)}>{busy ? 'One moment…' : needsCode ? 'Continue' : 'Sign in'}</button>
      <Pill onClick={onDone}>Not now</Pill>
    </form>
  )
}
