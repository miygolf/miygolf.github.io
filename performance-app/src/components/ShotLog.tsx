import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, ChevronRight, Crosshair, MapPin, Play, Undo2 } from 'lucide-react'
import { distance, lineLength } from '../lib/geo'
import { useSettle } from '../hooks/useSettle'
import { fromMetres, toMetres, unitShort, formatDistance } from '../lib/units'
import { usePro } from '../lib/pro'
import { benchVs, fmtSg, fromGreenUnit, greenUnit, holeSg, lieName, trackPutts, trackStrokes } from '../lib/sg'
import { ON_TEE, dropLast, firstGap, fromCard, holeOut, holeTarget, nextGap, placeFor, readHole, readSpot, relie, replayFrom, shotsOf, waits, withShots, wrongDistance } from '../lib/shots'
import { showDist, sideText, toHole } from '../lib/shotwords'
import { clubName, type ClubStat } from '../lib/clubs'
import type { CourseHole, HoleScore, LatLng, Lie, ShotPos, TrackedShot, Units, Club } from '../lib/types'
import type { GeoFix, useGeolocation } from '../hooks/useGeolocation'
import { useSgBench } from '../hooks/useSgBench'
import { ClubRow, DistanceInput, LiePicker, PuttChips, asText, likelyClubs } from './ShotFields'
import ShotEditor from './ShotEditor'
import ShotStrip from './ShotStrip'
import { Button, cx } from './ui'

/** A position worse than this (metres) would give a wrong distance. */
export const MARK = 50

interface Props {
  hole: HoleScore
  units: Units
  bag: Club[]
  stats?: Map<string, ClubStat>
  /** The mapped hole: its length, green, and what a position is lying in. */
  course?: CourseHole
  /** Position good enough to measure from, or null. */
  live: GeoFix | null
  /** While the round is on: turns GPS on from here, or says why it is not helping. */
  gps?: ReturnType<typeof useGeolocation>
  onChange: (patch: (h: HoleScore) => Partial<HoleScore>) => void
  /** Inside another card: no frame and no folding. */
  bare?: boolean
  /** Link to this hole's replay, once it has shots. */
  replay?: string
  /** Opens the hole map for placing shots. */
  mapLink?: string
  /** Saves the middle of this hole's green on the course. */
  onGreen?: (p: LatLng) => void
  /** Moves a shot and all after it to another hole of the round. */
  onSend?: (shot: number, hole: number) => void
  holes?: { idx: number; number: number }[]
}

/**
 * Shot by shot for one hole. One question at a time: where is the ball now, how far is it, which club.
 * On the course a GPS position answers the first two; afterwards the map or a few taps do.
 */
export default function ShotLog({ hole, units, bag, stats, course, live, gps, onChange, bare, replay, mapLink, onGreen, onSend, holes }: Props) {
  const [bench] = useSgBench()
  // What a shot was worth is part of Pro; recording shots is not.
  const pro = usePro().open
  const track = shotsOf(hole, course)
  const n = track.length
  const [open, setOpen] = useState(bare || n > 0)
  const [edit, setEdit] = useState<number | null>(null)
  const [more, setMore] = useState(false)
  const [all, setAll] = useState(false)
  const strokes = trackStrokes(track)
  const gap = nextGap(hole, track, course)
  const agrees = hole.strokes != null && strokes === hole.strokes
  const complete = agrees && firstGap(track) < 0
  // Distances that only wait for the green, and one that does not fit where the shot was played.
  const waiting = track.filter(s => waits(s, hole, course)).length
  const off = track.findIndex(s => wrongDistance(s, hole, course) != null)
  const unsure = complete ? track.findIndex(s => s.guess) : -1
  const settling = useSettle(`${n}-${gap}-${strokes}-${complete}`)
  const sg = pro ? holeSg({ ...hole, track }, bench) : null
  const rows = readHole(hole, course, bench)
  const change = (fn: (t: TrackedShot[]) => TrackedShot[]) => onChange(h => withShots(h, fn(shotsOf(h, course)), course))
  const card = hole.strokes != null && strokes < hole.strokes ? fromCard(hole, lineLength(course?.line), course) : null

  useEffect(() => setMore(false), [n, hole.number])

  // On the course the next shot matters, so earlier ones fold away. The strip still shows them.
  const folded = !all && !complete && gap < 0 && n > 2 && hole.strokes == null

  const body = (
    <div className={cx('space-y-3', settling && 'pointer-events-none')}>
      {n > 0 && <ShotStrip rows={rows} bag={bag} units={units} onSelect={setEdit} />}

      {n > 0 && (
        <ol className="space-y-1" aria-label={`Shots on hole ${hole.number}`}>
          {(folded ? rows.slice(-1) : rows).map(r => {
            const club = clubName(bag, r.shot.club)
            const side = sideText(r.leg?.reliable ? r.leg.side : null, units)
            const after = r.holed ? 'In the hole' : r.left != null ? `${toHole(r.left, rows[r.i + 1].shot.lie, units)} left` : null
            return (
              <li key={r.i}>
                <button type="button" onClick={() => setEdit(r.i)} aria-label={`Change shot ${r.i + 1}`} className="flex min-h-12 w-full items-center gap-2.5 rounded-xl bg-ink-800 px-2.5 py-1.5 text-left active:bg-ink-700">
                  <span className="tabular grid size-7 shrink-0 place-items-center rounded-full bg-ink-600 text-xs font-bold text-white">{r.i + 1}</span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-sm font-semibold text-white">
                      {lieName(r.shot.lie)} · {waits(r.shot, hole, course) ? <span className="font-medium text-silver-400">distance follows</span> : <span className={cx('tabular', r.shot.dist == null && 'text-warn')}>{r.shot.dist == null ? 'how far?' : showDist(r.shot, units)}</span>}
                      {r.shot.lie !== 'G' && <span className={cx('font-medium', club ? 'text-silver-300' : 'text-silver-500')}> · {club ?? 'no club'}</span>}
                    </span>
                    <span className="block truncate text-xs text-silver-400">
                      {r.shot.pen ? <b className="text-warn">+{r.shot.pen} penalty · </b> : null}
                      {r.shot.guess && <b className="text-warn">Check the lie · </b>}
                      {[r.leg?.length != null && r.shot.lie !== 'G' ? `went ${formatDistance(r.leg.length, units)}` : null, side, after].filter(Boolean).join(' · ') || (r.i === n - 1 && !complete ? 'Ball in play' : '')}
                    </span>
                  </span>
                  {pro && r.sg != null && <span className={cx('tabular shrink-0 text-sm font-bold', r.sg >= 0.1 ? 'text-good' : r.sg <= -0.1 ? 'text-bad' : 'text-silver-300')}>{fmtSg(r.sg, 2)}</span>}
                  <ChevronRight className="size-4 shrink-0 text-silver-500" aria-hidden />
                </button>
              </li>
            )
          })}
        </ol>
      )}
      {folded && <button type="button" onClick={() => setAll(true)} className="-mt-1 h-9 w-full text-xs font-semibold text-silver-400">Show all {n} shots</button>}

      {off >= 0 && (
        <div className="rounded-xl border border-warn/30 bg-warn/[0.06] px-3 py-2.5 text-sm text-silver-200" role="group" aria-label={`Distance of shot ${off + 1}`}>
          <p>Shot {off + 1}: you said {showDist(track[off], units)}. Where it was played, it is {formatDistance(wrongDistance(track[off], hole, course), units)}.</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button className="!h-10 !px-3 text-sm" onClick={() => change(t => t.map((s, i) => (i === off ? { ...s, dist: Math.round(wrongDistance(s, hole, course)! * 10) / 10, auto: true } : s)))}>Use {formatDistance(wrongDistance(track[off], hole, course), units)}</Button>
            <Button className="!h-10 !px-3 text-sm" onClick={() => change(t => t.map((s, i) => (i === off ? { ...s, kept: true } : s)))}>Keep {showDist(track[off], units)}</Button>
          </div>
        </div>
      )}
      {unsure >= 0 && (
        <div className="space-y-2 rounded-xl border border-warn/30 bg-warn/[0.06] px-3 py-2.5" role="group" aria-label={`Lie of shot ${unsure + 1}`}>
          <p className="text-sm text-silver-200">What was shot {unsure + 1} lying in?</p>
          <LiePicker tee={false} value={null} label={`Shot ${unsure + 1} was lying in`} onChange={l => change(t => t.map((s, i) => (i === unsure ? relie(s, l, hole, course) : s)))} />
        </div>
      )}

      {waiting > 0 && onGreen && (agrees || track.some(s => s.lie === 'G')) && (
        <div className="rounded-xl border border-white/10 bg-ink-800 px-3 py-2.5">
          <p className="text-sm text-silver-200">{waiting === 1 ? 'One distance is' : `${waiting} distances are`} waiting: this green is not on the map yet.</p>
          {live && live.accuracy <= 20 ? (
            <Button className="mt-2 !h-11 w-full text-sm" onClick={() => onGreen({ lat: live.lat, lng: live.lng })}><Crosshair className="size-4" aria-hidden /> I’m on the green now</Button>
          ) : (
            <p className="mt-0.5 text-xs text-silver-400">{mapLink ? 'Show where it is with “Place on the map”, or type the distance.' : 'Type the distance to fill it in.'}</p>
          )}
        </div>
      )}

      {complete && !more ? (
        <div aria-live="polite" className="space-y-2">
          {sg && (
            <p className="text-sm text-silver-300">
              This hole: <b className={cx('tabular', sg.split.total >= 0.05 ? 'text-good' : sg.split.total <= -0.05 ? 'text-bad' : 'text-white')}>{fmtSg(sg.split.total, 2)}</b> strokes gained against {benchVs(bench)}.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {replay && <Link to={replay} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-ink-900 text-sm font-semibold text-silver-100 active:bg-ink-800"><Play className="size-4" aria-hidden /> Replay</Link>}
            <Button className={cx('!h-11 text-sm', !replay && 'col-span-2')} onClick={() => setMore(true)}>Add a shot</Button>
          </div>
        </div>
      ) : (
        <>
          {hole.strokes != null && !agrees && n > 0 && (
            <div className="rounded-xl border border-warn/30 bg-warn/[0.06] px-3 py-2.5 text-sm text-silver-200">
              <p>Your score is {hole.strokes}, but {n === 1 ? 'this shot adds' : 'these shots add'} up to {strokes}.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {card && <Button className="!h-10 !px-3 text-sm" onClick={() => change(() => card)}>Add the missing {card.length - n === 1 ? 'shot' : `${card.length - n} shots`}</Button>}
                <Button className="!h-10 !px-3 text-sm" onClick={() => onChange(h => holeOut(h, course))}>Set score to {strokes}</Button>
              </div>
            </div>
          )}
          {n === 0 && card && (
            <div className="rounded-xl border border-white/10 bg-ink-800 px-3 py-2.5 text-sm text-silver-200">
              <p>Already scored {hole.strokes} here? The shots can be laid out from your card, so you only add the distances.</p>
              <Button className="mt-2 !h-10 w-full !px-3 text-sm" onClick={() => change(() => card)}>Lay out {card.length === 1 ? 'the shot' : `${card.length} shots`} from my score</Button>
            </div>
          )}
          <NextShot key={`${hole.number}-${n}-${gap}`} hole={hole} track={track} gap={gap} units={units} bag={bag} stats={stats} course={course} live={live} gps={gps} change={change} onHoled={() => onChange(h => holeOut(h, course))} />
        </>
      )}

      {(n > 0 || mapLink) && (
        <div className={cx('grid gap-2', n > 0 && mapLink && 'grid-cols-2')}>
          {mapLink && <Link to={mapLink} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-silver-200 active:bg-white/5"><MapPin className="size-4" aria-hidden /> Place on the map</Link>}
          {n > 0 && <Button variant="ghost" className="!h-11 !px-2 text-sm" onClick={() => change(dropLast)}><Undo2 className="size-4" aria-hidden /> Remove shot {n}</Button>}
        </div>
      )}
      {edit != null && track[edit] && (
        <ShotEditor
          key={edit}
          shot={track[edit]}
          index={edit}
          units={units}
          bag={bag}
          stats={stats}
          holes={holes}
          onSend={onSend && (to => (setEdit(null), onSend(edit, to)))}
          onClose={() => setEdit(null)}
          onSave={s => (change(t => t.map((x, i) => (i === edit ? s : x))), setEdit(null))}
          onDelete={() => (change(t => t.filter((_, i) => i !== edit)), setEdit(null))}
          onInsert={() => change(t => [...t.slice(0, edit), { lie: edit === 0 ? 'T' : t[edit - 1].lie === 'G' ? 'G' : 'F', dist: null, ...(edit === 0 ? {} : { guess: true }) }, ...t.slice(edit)])}
        />
      )}
    </div>
  )

  if (bare) return body
  return (
    <section className="rounded-2xl border border-white/10 bg-ink-900">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
        <span>
          <span className="block font-semibold text-white">Shot by shot</span>
          <span className="block text-xs text-silver-400">{n === 0 ? 'Optional · see where strokes go' : `${n} shot${n === 1 ? '' : 's'}${sg ? ` · strokes gained ${fmtSg(sg.split.total)}` : gap >= 0 ? ' · a distance is missing' : ''}`}</span>
        </span>
        <ChevronDown className={cx('size-5 shrink-0 text-silver-400 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && <div className="border-t border-white/[0.06] p-3">{body}</div>}
    </section>
  )
}

/** Asks for one shot: a new one, or the first with something missing. */
function NextShot({ hole, track, gap, units, bag, stats, course, live, gps, change, onHoled }: { hole: HoleScore; track: TrackedShot[]; gap: number; units: Units; bag: Club[]; stats?: Map<string, ClubStat>; course?: CourseHole; live: GeoFix | null; gps?: Props['gps']; change: (fn: (t: TrackedShot[]) => TrackedShot[]) => void; onHoled: () => void }) {
  const filling = gap >= 0
  const i = filling ? gap : track.length
  const now = filling ? track[i] : undefined
  const prev = track[i - 1]
  // The card may already say that only putts are left.
  const left = hole.strokes != null ? hole.strokes - trackStrokes(track) : null
  const puttsLeft = left != null && hole.putts != null && left > 0 && left <= hole.putts - trackPutts(track)
  const start: Lie = now?.lie ?? (i === 0 ? 'T' : prev?.lie === 'G' || puttsLeft ? 'G' : 'F')
  const [lie, setLie] = useState<Lie>(start)
  const [said, setSaid] = useState(i === 0 || start === 'G' || (filling && !now?.guess))
  /** The player has been asked whether a shot that ends further away is meant, or whether a long one went in. */
  const [sure, setSure] = useState(false)
  const [longOne, setLongOne] = useState(false)
  /** One tap saves one shot, however fast the second one comes: a sent question is closed until the next one is here. */
  const [sent, setSent] = useState(false)
  useEffect(() => {
    if (!sent) return
    // Still here after a second: the save did not work, so it can be tried again.
    const t = setTimeout(() => setSent(false), 1000)
    return () => clearTimeout(t)
  }, [sent])
  const [pos, setPos] = useState<ShotPos | null>(null)
  const known = i === 0 ? lineLength(course?.line) : null
  const [text, setText] = useState(now?.dist != null ? asText(now.dist, units) : known ? asText(known, units) : '')
  const [err, setErr] = useState<string | null>(null)
  const tee = course?.line?.[0]
  const green = lie === 'G'
  const unit = green ? greenUnit(units) : unitShort(units)

  // The course map can arrive after the screen: fill in the hole length then, unless something was typed.
  const filled = useRef(text)
  useEffect(() => {
    if (!known) return
    const t = asText(known, units)
    if (now?.dist == null) setText(cur => (cur === '' || cur === filled.current ? t : cur))
    filled.current = t
  }, [known, units, now?.dist])

  const v = Number(text.replace(',', '.'))
  const cap = units === 'yards' ? 700 : 640
  const max = green ? (units === 'yards' ? 200 : 60) : cap
  const metres = text.trim() && Number.isFinite(v) && v > 0 ? (green ? fromGreenUnit(v, units) : toMetres(v, units)) : null
  const reach = i === 0 ? Math.round(fromMetres(hole.par === 3 ? 230 : hole.par === 4 ? 460 : 600, units)) : prev?.dist != null && prev.lie !== 'G' ? Math.min(cap, Math.max(30, Math.round(fromMetres(prev.dist, units) * 1.05))) : Math.round(fromMetres(200, units))
  const measured = pos ? readSpot(pos, i, hole, course) : null
  const auto = !!measured?.auto && !green && text === asText(measured.dist!, units)

  const here = () => {
    if (!live) return
    const p: ShotPos = { lat: live.lat, lng: live.lng, acc: Math.round(live.accuracy), by: 'gps' }
    const spot = readSpot(p, i, hole, course)
    setPos(p)
    setLie(spot.lie)
    setSaid(!spot.guess)
    setText(spot.dist != null ? asText(spot.dist, units) : known ? asText(known, units) : '')
    setErr(null)
    navigator.vibrate?.(20)
  }
  const chooseLie = (l: Lie) => {
    if ((l === 'G') !== green) setText('')
    setLie(l)
    setSaid(true)
    setErr(null)
  }
  const commit = (m: number | null, club: string | null) => {
    if (sent) return
    // Where the phone is comes along by itself when it fits: on the tee, or as far from the hole as the player says.
    const onTee = i === 0 && live && tee && live.accuracy <= MARK && distance(live, tee) <= ON_TEE
    const place = pos ?? now?.pos ?? (filling ? null : onTee ? ({ lat: live.lat, lng: live.lng, acc: Math.round(live.accuracy), by: 'gps' } as ShotPos) : i > 0 && prev?.lie !== 'G' ? placeFor(live, lie, m, hole, course) : null)
    if (m == null && (green || !place || !noGreen || filling)) return setErr(green ? 'Pick how long the putt is.' : usable && !pos ? `Set how far it is to the hole, or tap “${i === 0 ? 'I’m on the tee' : 'I’m at my ball'}”.` : 'Set how far it is to the hole first.')
    if (m != null && m > (green ? 61 : 640)) return setErr(`That is too far. Up to ${max} ${unit}.`)
    if (m != null && !sure && !filling && prev?.dist != null && m > prev.dist + 40) {
      setSure(true)
      return setErr(`Further from the hole than shot ${i}? If this is another hole, go to that one first. Tap again to keep it.`)
    }
    setSent(true)
    const s: TrackedShot = { ...now, lie, dist: m == null ? null : Math.round(m * 10) / 10, at: now?.at ?? new Date().toISOString() }
    delete s.guess
    delete s.auto
    delete s.todo
    if (place) s.pos = place
    if (m != null && (auto || (now?.auto && text === asText(now.dist!, units)) || (i === 0 && known != null && text === asText(known, units)))) s.auto = true
    if (!said && lie !== 'G' && i > 0) s.guess = true
    const c = club ?? now?.club ?? (green ? 'PT' : null)
    if (c) s.club = c
    change(t => (filling ? t.map((x, k) => (k === i ? s : x)) : [...t, s]))
    navigator.vibrate?.(20)
  }
  const putt = (n: number) => commit(fromGreenUnit(n, units), null)

  const clubs = likelyClubs(bag, stats, metres, i === 0)
  const canHole = !filling && track.length > 0 && hole.strokes == null
  /** Putting or close to the hole: going in is the likely answer. */
  const close = !!prev && (prev.lie === 'G' || (prev.dist != null && prev.dist < 35))
  const question = i === 0 ? (now?.todo && now.dist != null ? 'Tee shot: which club?' : 'Tee shot') : filling ? `Shot ${i + 1}: ${lieName(lie).toLowerCase()}, how far from the hole?` : green && prev?.lie === 'G' ? `Missed? How long is putt ${trackPutts(track) + 1}?` : `Shot ${i + 1}: where is your ball?`
  const usable = live && live.accuracy <= MARK && !filling
  /** Nothing to measure to yet: a place is enough, the distance follows. */
  const noGreen = !holeTarget(hole, course)
  const later = noGreen && !!pos && !green && !known
  const weak = gps && !usable && !filling && !pos ? (gps.status === 'asking' ? 'Finding you…' : gps.status === 'active' ? (gps.fix && !gps.stale ? `GPS ±${Math.round(fromMetres(gps.fix.accuracy, units))} ${unitShort(units)}, too weak` : 'Waiting for GPS…') : gps.status === 'denied' ? 'GPS is blocked' : gps.status === 'timeout' || gps.status === 'unavailable' ? 'No GPS signal' : null) : null
  const distanceInput = (
    <DistanceInput
      text={text}
      onText={t => (setText(t), setErr(null))}
      max={Math.max(reach, metres ? Math.round(fromMetres(metres, units)) : 0)}
      unit={unit}
      label={`Distance to the hole in ${units}`}
      invalid={!!err}
      hint={err ?? (auto ? 'From your position to the middle of the green.' : i === 0 && known && text === asText(known, units) ? 'Hole length from the course map.' : 'To the hole. Your yardage or a good guess.')}
    />
  )

  return (
    <div className={cx('space-y-3 rounded-2xl border border-white/10 bg-ink-850 p-3', sent && 'pointer-events-none')} role="group" aria-label={i === 0 ? 'Tee shot' : `Shot ${i + 1}`}>
      {canHole && close && (
        <Button variant="primary" className="w-full" onClick={onHoled}>
          <Check className="size-4" aria-hidden /> It went in: score {trackStrokes(track)}
        </Button>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-white">{question}</span>
        {usable && !pos && prev?.lie !== 'G' && (
          <button type="button" onClick={here} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-good/15 px-3.5 text-sm font-semibold text-good">
            <Crosshair className="size-4" aria-hidden /> {i === 0 ? 'I’m on the tee' : 'I’m at my ball'}
          </button>
        )}
        {gps?.status === 'idle' && !filling && !pos && !usable && (
          <button type="button" onClick={gps.start} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-3.5 text-sm font-semibold text-silver-100">
            <Crosshair className="size-4" aria-hidden /> Use GPS
          </button>
        )}
        {weak && <span className="shrink-0 text-xs font-medium text-silver-400" role="status">{weak}</span>}
        {pos && <span className="shrink-0 text-xs font-semibold text-good">Placed, ±{Math.round(fromMetres(pos.acc, units))} {unitShort(units)}</span>}
      </div>

      {i > 0 && !filling && <LiePicker value={said ? lie : null} onChange={chooseLie} label={`Shot ${i + 1} lie`} tee={false} />}
      {filling && now?.guess && <LiePicker value={said ? lie : null} onChange={chooseLie} label={`Shot ${i + 1} lie`} tee={i === 0} />}

      {(said || i === 0 || pos || filling) && (
        <>
          {green ? (
            <>
              <PuttChips units={units} onPick={putt} />
              <details className="text-sm text-silver-300">
                <summary className="cursor-pointer py-1 text-xs text-silver-400">Another length</summary>
                <div className="mt-1.5 grid grid-cols-[1fr_auto] items-start gap-2">
                  <DistanceInput text={text} onText={t => (setText(t), setErr(null))} max={units === 'yards' ? 100 : 30} unit={unit} label={`Putt length in ${units === 'yards' ? 'feet' : 'metres'}`} invalid={!!err} hint={err ?? undefined} />
                  <Button className="!h-12" onClick={() => commit(metres, null)}>Add</Button>
                </div>
              </details>
            </>
          ) : (
            <>
              {later ? (
                <>
                  <p className="text-sm text-silver-300">This green is not on the map yet. The distance follows when it is, or when you tap “I’m at my ball” at your first putt.</p>
                  <details className="text-sm text-silver-300">
                    <summary className="cursor-pointer py-1 text-xs text-silver-400">Type a distance now</summary>
                    <div className="mt-1.5">{distanceInput}</div>
                  </details>
                </>
              ) : distanceInput}
              {filling && now?.club ? (
                <Button variant="primary" className="w-full" onClick={() => commit(metres, null)}>Save distance</Button>
              ) : (
                <div className="overflow-hidden">
                  <p className="mb-1.5 text-xs text-silver-400">Tap the club to {filling ? 'save' : 'add'} shot {i + 1}</p>
                  <ClubRow clubs={clubs} label={`Club for shot ${i + 1}`} onPick={id => commit(metres, id)} none="No club" />
                </div>
              )}
            </>
          )}
        </>
      )}

      {!filling && prev && prev.lie !== 'G' && !prev.pen && (
        <div className="flex items-center gap-2 border-t border-white/[0.06] pt-2.5">
          <span className="min-w-0 flex-1 text-xs text-silver-400">Trouble with shot {i}?</span>
          <button type="button" className="h-10 rounded-lg border border-white/10 px-3 text-[13px] font-semibold text-silver-200 active:bg-ink-700" onClick={() => change(t => t.map((x, k) => (k === i - 1 ? { ...x, pen: 1 } : x)))}>Drop +1</button>
          <button type="button" className="h-10 rounded-lg border border-white/10 px-3 text-[13px] font-semibold text-silver-200 active:bg-ink-700" onClick={() => change(replayFrom)}>OB or lost +1</button>
        </div>
      )}
      {!filling && prev?.pen && prev.lie !== 'G' ? <p className="text-xs text-warn">Shot {i} has a penalty stroke. Add the spot you play from next.</p> : null}
      {canHole && !close && !longOne && (
        <button type="button" onClick={() => setLongOne(true)} className="h-10 w-full text-sm font-medium text-silver-400 underline underline-offset-4">Shot {track.length} went in the hole</button>
      )}
      {canHole && !close && longOne && (
        <div role="group" aria-label={`Did shot ${track.length} go in?`} className="flex items-center gap-2 border-t border-white/[0.06] pt-2.5">
          <span className="min-w-0 flex-1 text-sm text-silver-200">{prev?.dist != null ? `Holed from ${showDist(prev, units)}?` : `Shot ${track.length} went in?`}</span>
          <Button className="!h-10 !px-3 text-sm" onClick={() => setLongOne(false)}>No</Button>
          <Button variant="primary" className="!h-10 !px-3 text-sm" onClick={onHoled}>Yes, score {trackStrokes(track)}</Button>
        </div>
      )}
    </div>
  )
}
