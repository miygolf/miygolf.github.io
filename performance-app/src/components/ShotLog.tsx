import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, ChevronRight, Crosshair, MapPin, Play, Undo2 } from 'lucide-react'
import { distance, lineLength } from '../lib/geo'
import { fromMetres, toMetres, unitShort, formatDistance } from '../lib/units'
import { benchVs, fmtSg, fromGreenUnit, greenUnit, holeSg, lieName, trackPutts, trackStrokes } from '../lib/sg'
import { firstGap, fromCard, holeOut, readHole, readSpot, replayFrom, shotsOf, withShots } from '../lib/shots'
import { showDist, sideText, toHole } from '../lib/shotwords'
import { clubName, type ClubStat } from '../lib/clubs'
import type { CourseHole, HoleScore, Lie, ShotPos, TrackedShot, Units, Club } from '../lib/types'
import type { GeoFix } from '../hooks/useGeolocation'
import { useSgBench } from '../hooks/useSgBench'
import { ClubRow, DistanceInput, LiePicker, PuttChips, asText, likelyClubs } from './ShotFields'
import ShotEditor from './ShotEditor'
import ShotStrip from './ShotStrip'
import { Button, cx } from './ui'

/** A position worse than this (metres) would give a wrong distance. */
export const MARK = 50
/** This close to the mapped tee, the player is on it. */
const ON_TEE = 40

interface Props {
  hole: HoleScore
  units: Units
  bag: Club[]
  stats?: Map<string, ClubStat>
  /** The mapped hole: its length, green, and what a position is lying in. */
  course?: CourseHole
  /** Position good enough to measure from, or null. */
  live: GeoFix | null
  onChange: (patch: (h: HoleScore) => Partial<HoleScore>) => void
  /** Inside another card: no frame and no folding. */
  bare?: boolean
  /** Link to this hole's replay, once it has shots. */
  replay?: string
  /** Opens the hole map for placing shots. */
  mapLink?: string
}

/**
 * Shot by shot for one hole. One question at a time: where is the ball now, how far is it, which club.
 * On the course a GPS position answers the first two; afterwards the map or a few taps do.
 */
export default function ShotLog({ hole, units, bag, stats, course, live, onChange, bare, replay, mapLink }: Props) {
  const [bench] = useSgBench()
  const track = shotsOf(hole, course)
  const n = track.length
  const [open, setOpen] = useState(bare || n > 0)
  const [edit, setEdit] = useState<number | null>(null)
  const [more, setMore] = useState(false)
  const [all, setAll] = useState(false)
  const strokes = trackStrokes(track)
  const gap = firstGap(track)
  const agrees = hole.strokes != null && strokes === hole.strokes
  const complete = agrees && gap < 0
  const sg = holeSg({ ...hole, track }, bench)
  const rows = readHole(hole, course, bench)
  const change = (fn: (t: TrackedShot[]) => TrackedShot[]) => onChange(h => withShots(h, fn(shotsOf(h, course)), course))
  const card = hole.strokes != null && strokes < hole.strokes ? fromCard(hole, lineLength(course?.line), course) : null

  useEffect(() => setMore(false), [n, hole.number])

  // On the course the next shot matters, so earlier ones fold away. The strip still shows them.
  const folded = !all && !complete && gap < 0 && n > 2 && hole.strokes == null

  const body = (
    <div className="space-y-3">
      {n > 0 && <ShotStrip rows={rows} bag={bag} units={units} onSelect={setEdit} />}

      {n > 0 && (
        <ol className="space-y-1" aria-label={`Shots on hole ${hole.number}`}>
          {(folded ? rows.slice(-1) : rows).map(r => {
            const club = clubName(bag, r.shot.club)
            const off = sideText(r.leg?.reliable ? r.leg.side : null, units)
            const after = r.holed ? 'In the hole' : r.left != null ? `${toHole(r.left, rows[r.i + 1].shot.lie, units)} left` : null
            return (
              <li key={r.i}>
                <button type="button" onClick={() => setEdit(r.i)} aria-label={`Change shot ${r.i + 1}`} className="flex min-h-12 w-full items-center gap-2.5 rounded-xl bg-ink-800 px-2.5 py-1.5 text-left active:bg-ink-700">
                  <span className="tabular grid size-7 shrink-0 place-items-center rounded-full bg-ink-600 text-xs font-bold text-white">{r.i + 1}</span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-sm font-semibold text-white">
                      {lieName(r.shot.lie)} · <span className={cx('tabular', r.shot.dist == null && 'text-warn')}>{r.shot.dist == null ? 'how far?' : showDist(r.shot, units)}</span>
                      {r.shot.lie !== 'G' && <span className={cx('font-medium', club ? 'text-silver-300' : 'text-silver-500')}> · {club ?? 'no club'}</span>}
                    </span>
                    <span className="block truncate text-xs text-silver-400">
                      {r.shot.pen ? <b className="text-warn">+{r.shot.pen} penalty · </b> : null}
                      {r.shot.guess && <b className="text-warn">Check the lie · </b>}
                      {[r.leg?.length != null && r.shot.lie !== 'G' ? `went ${formatDistance(r.leg.length, units)}` : null, off, after].filter(Boolean).join(' · ') || (r.i === n - 1 && !complete ? 'Ball in play' : '')}
                    </span>
                  </span>
                  {r.sg != null && <span className={cx('tabular shrink-0 text-sm font-bold', r.sg >= 0.1 ? 'text-good' : r.sg <= -0.1 ? 'text-bad' : 'text-silver-300')}>{fmtSg(r.sg, 2)}</span>}
                  <ChevronRight className="size-4 shrink-0 text-silver-500" aria-hidden />
                </button>
              </li>
            )
          })}
        </ol>
      )}
      {folded && <button type="button" onClick={() => setAll(true)} className="-mt-1 h-9 w-full text-xs font-semibold text-silver-400">Show all {n} shots</button>}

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
          <NextShot key={`${hole.number}-${n}-${gap}`} hole={hole} track={track} gap={gap} units={units} bag={bag} stats={stats} course={course} live={live} change={change} onHoled={() => onChange(h => holeOut(h, course))} />
        </>
      )}

      {(n > 0 || mapLink) && (
        <div className={cx('grid gap-2', n > 0 && mapLink && 'grid-cols-2')}>
          {mapLink && <Link to={mapLink} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-silver-200 active:bg-white/5"><MapPin className="size-4" aria-hidden /> Place on the map</Link>}
          {n > 0 && <Button variant="ghost" className="!h-11 !px-2 text-sm" onClick={() => change(t => t.slice(0, -1))}><Undo2 className="size-4" aria-hidden /> Remove shot {n}</Button>}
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
function NextShot({ hole, track, gap, units, bag, stats, course, live, change, onHoled }: { hole: HoleScore; track: TrackedShot[]; gap: number; units: Units; bag: Club[]; stats?: Map<string, ClubStat>; course?: CourseHole; live: GeoFix | null; change: (fn: (t: TrackedShot[]) => TrackedShot[]) => void; onHoled: () => void }) {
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
  const [pos, setPos] = useState<ShotPos | null>(null)
  const known = i === 0 ? lineLength(course?.line) : null
  const [text, setText] = useState(known ? asText(known, units) : '')
  const [err, setErr] = useState<string | null>(null)
  const tee = course?.line?.[0]
  const green = lie === 'G'
  const unit = green ? greenUnit(units) : unitShort(units)

  // The course map can arrive after the screen: fill in the hole length then, unless something was typed.
  const filled = useRef(text)
  useEffect(() => {
    if (!known) return
    const t = asText(known, units)
    setText(cur => (cur === '' || cur === filled.current ? t : cur))
    filled.current = t
  }, [known, units])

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
    setText(spot.dist != null ? asText(spot.dist, units) : '')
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
    if (m == null) return setErr(green ? 'Pick how long the putt is.' : 'Set how far it is to the hole first.')
    if (m > (green ? 61 : 640)) return setErr(`That is too far. Up to ${max} ${unit}.`)
    const place = pos ?? (i === 0 && live && tee && live.accuracy <= MARK && distance(live, tee) <= ON_TEE ? ({ lat: live.lat, lng: live.lng, acc: Math.round(live.accuracy), by: 'gps' } as ShotPos) : null)
    const s: TrackedShot = { ...now, lie, dist: Math.round(m * 10) / 10, at: now?.at ?? new Date().toISOString() }
    delete s.guess
    delete s.auto
    if (place) s.pos = place
    if (auto || (i === 0 && !place && known != null && text === asText(known, units))) s.auto = true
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
  const question = i === 0 ? 'Tee shot' : filling ? `Shot ${i + 1}: ${lieName(lie).toLowerCase()}, how far from the hole?` : green && prev?.lie === 'G' ? `Missed? How long is putt ${trackPutts(track) + 1}?` : `Shot ${i + 1}: where is your ball?`
  const usable = live && live.accuracy <= MARK && !filling

  return (
    <div className="space-y-3 rounded-2xl border border-white/10 bg-ink-850 p-3" role="group" aria-label={i === 0 ? 'Tee shot' : `Shot ${i + 1}`}>
      {canHole && close && (
        <Button variant="primary" className="w-full" onClick={onHoled}>
          <Check className="size-4" aria-hidden /> It went in: score {trackStrokes(track)}
        </Button>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-white">{question}</span>
        {usable && !pos && (
          <button type="button" onClick={here} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-good/15 px-3.5 text-sm font-semibold text-good">
            <Crosshair className="size-4" aria-hidden /> {i === 0 ? 'I’m on the tee' : 'I’m at my ball'}
          </button>
        )}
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
              <DistanceInput
                text={text}
                onText={t => (setText(t), setErr(null))}
                max={Math.max(reach, metres ? Math.round(fromMetres(metres, units)) : 0)}
                unit={unit}
                label={`Distance to the hole in ${units}`}
                invalid={!!err}
                hint={err ?? (auto ? 'From your position to the middle of the green.' : i === 0 && known && text === asText(known, units) ? 'Hole length from the course map.' : 'To the hole. Your yardage or a good guess.')}
              />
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
      {canHole && !close && (
        <button type="button" onClick={onHoled} className="h-10 w-full text-sm font-medium text-silver-400 underline underline-offset-4">Shot {track.length} went in the hole</button>
      )}
    </div>
  )
}
