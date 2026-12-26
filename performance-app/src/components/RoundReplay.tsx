import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, SkipBack } from 'lucide-react'
import { clubLabel, clubName } from '../lib/clubs'
import { benchVs, fmtSg, holeSg, lieName, SG_CATS, sgWhy, trackStrokes, type Bench } from '../lib/sg'
import { findHole, holeTarget, loggedHole, readHole, shotsOf, STRIKES, type ShotRow } from '../lib/shots'
import { showDist, sideText, toHole, whyText } from '../lib/shotwords'
import { formatDistance } from '../lib/units'
import { fmt } from '../lib/stats'
import type { Club, Course, HoleScore, Round, Units } from '../lib/types'
import CaddieMap from './CaddieMap'
import ShotStrip from './ShotStrip'
import { Card, cx } from './ui'

/** Colours that hold up on a satellite photo in either look. Signed numbers always stand beside them. */
const UP = '#7ee2b8'
const DOWN = '#ff8a80'
const EVEN = '#f1f1f3'
const PAD = { top: 48, right: 62, bottom: 134, left: 34 }

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
/** Seconds a shot takes on screen, and the look at where it finished. */
const pace = (r: ShotRow) => (r.shot.lie === 'G' ? 0.8 : 1.3)
const REST = 0.5

const scoreText = (h: HoleScore) => (h.strokes == null ? (h.picked ? 'Picked up' : 'No score') : `${h.strokes} (${fmt.toPar(h.strokes - h.par)})`)

/** A round looked at shot by shot: the hole on the map, each shot in turn, and what it was worth. */
export default function RoundReplay({ round, course, bag, units, bench, hole: at, shot, onHole }: { round: Round; course?: Course; bag: Club[]; units: Units; bench: Bench; hole: number; /** Opens on this shot (0 = the first). */ shot?: number | null; onHole: (i: number) => void }) {
  const list = useMemo(() => round.holes.map((h, i) => ({ i, h })).filter(x => shotsOf(x.h).length > 0), [round])
  const idx = loggedHole(round.holes, at)
  const place = list.findIndex(x => x.i === idx)
  const raw = round.holes[idx]
  const ch = findHole(course, raw)
  const h = useMemo(() => ({ ...raw, track: shotsOf(raw, ch), shots: [] }), [raw, ch])
  const rows = useMemo(() => readHole(h, ch, bench), [h, ch, bench])
  const sg = holeSg(h, bench)

  /** null = the whole hole. A number = that many shots played, with a part for the one in the air. */
  const [t, setT] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [sel, setSel] = useState<number | null>(shot != null && rows[shot] ? shot : null)
  const nav = useRef<HTMLDivElement>(null)
  const go = (i: number) => {
    setT(null)
    setSel(null)
    onHole(i)
  }

  useEffect(() => {
    const box = nav.current
    const chip = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (box && chip) box.scrollTo({ left: chip.offsetLeft - box.clientWidth / 2 + chip.clientWidth / 2 })
  }, [idx])

  // One clock for the whole hole; it moves to the next hole by itself, and stops after the last.
  const next = list[place + 1]?.i
  const move = useRef(onHole)
  move.current = onHole
  useEffect(() => {
    if (!playing) return
    let id = 0
    let last = performance.now()
    let shot = Math.floor(t ?? 0)
    let part = (t ?? 0) - shot
    let wait = 0
    const quiet = still()
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (wait > 0) wait -= dt
      else if (shot >= rows.length) {
        if (next == null) {
          setPlaying(false)
          setT(null)
          setSel(null)
          return
        }
        setT(0)
        setSel(0)
        move.current(next)
        return
      } else {
        part = quiet ? 1 : part + dt / pace(rows[shot])
        if (part >= 1) {
          shot++
          part = 0
          wait = shot >= rows.length ? 1.6 : quiet ? 2 : REST
        }
        setT(shot + ease(part))
        if (shot < rows.length && (part > 0 || quiet)) setSel(quiet ? Math.max(0, shot - 1) : shot)
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
    // `t` is where it starts from; after that the clock keeps its own time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, idx, rows, next])

  if (!list.length) return null

  const target = holeTarget(h, ch)
  const placed = rows.filter(r => r.shot.pos)
  const tone = (v: number | null) => (v == null ? undefined : v >= 0.1 ? UP : v <= -0.1 ? DOWN : EVEN)
  const holed = !!rows[rows.length - 1]?.holed
  const mapAt = t == null ? undefined : placed.filter(r => r.i < Math.floor(t)).length + (rows[Math.floor(t)]?.shot.pos ? t - Math.floor(t) : 0)
  const start = () => {
    if (playing) return setPlaying(false)
    if (t == null || t >= rows.length) {
      setT(0)
      setSel(0)
    }
    setPlaying(true)
  }
  const show = (i: number | null) => {
    setPlaying(false)
    setT(null)
    setSel(i)
  }
  const step = (d: number) => {
    const i = (sel ?? (d > 0 ? -1 : rows.length)) + d
    if (i >= 0 && i < rows.length) return show(i)
    const to = list[place + d]?.i
    if (to == null) return show(null)
    setPlaying(false)
    go(to)
  }

  const row = sel == null ? null : rows[sel]
  const controls = (caption: boolean) => (
    <div data-panel className="rounded-2xl bg-ink-950/85 p-1.5 text-white backdrop-blur">
      {caption && (
        <div className="flex h-9 items-center justify-between gap-3 px-2.5 text-sm">
          <span className="tabular min-w-0 truncate">{row ? <><b>{row.i + 1}. {row.shot.lie === 'G' ? 'Putt' : (clubName(bag, row.shot.club) ?? 'Shot')}</b> <span className="text-silver-300">{path(row, rows, units)}</span></> : <span className="text-silver-300">{rows.length} shots. Tap a ball to look at one.</span>}</span>
          {row?.sg != null && <b className="tabular shrink-0" style={{ color: tone(row.sg) }}>{fmtSg(row.sg, 2)}</b>}
        </div>
      )}
      <div className="flex items-center gap-1.5">
      <button type="button" onClick={start} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-white/15 px-3 text-sm font-semibold active:bg-white/25">
        {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />} {playing ? 'Pause' : t != null ? 'Go on' : 'Play the hole'}
      </button>
      <button type="button" aria-label="From the tee" onClick={() => (setT(0), setSel(0), setPlaying(true))} className="grid size-11 place-items-center rounded-xl active:bg-white/15"><SkipBack className="size-4" aria-hidden /></button>
      <button type="button" aria-label="Previous shot" onClick={() => step(-1)} className="grid size-11 place-items-center rounded-xl active:bg-white/15"><ChevronLeft className="size-5" aria-hidden /></button>
      <button type="button" aria-label="Next shot" onClick={() => step(1)} className="grid size-11 place-items-center rounded-xl active:bg-white/15"><ChevronRight className="size-5" aria-hidden /></button>
      </div>
    </div>
  )

  const why = row ? sgWhy(h, row.i, bench) : null

  return (
    <>
      <div ref={nav} className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Holes">
        {list.map(({ i, h: x }) => {
          const v = holeSg({ ...x, track: shotsOf(x, findHole(course, x)) }, bench)?.split.total ?? null
          return (
            <button key={i} type="button" aria-current={i === idx} aria-label={`Hole ${x.number}${v == null ? '' : `, strokes gained ${fmtSg(v)}`}`} onClick={() => (setPlaying(false), go(i))} className={cx('flex h-14 w-13 shrink-0 flex-col items-center justify-center rounded-xl border', i === idx ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-900 text-white')}>
              <span className="text-[15px] font-bold leading-tight">{x.number}</span>
              <span className={cx('tabular text-[11px] font-semibold leading-tight', i === idx ? '' : v == null ? 'text-silver-500' : v >= 0.1 ? 'text-good' : v <= -0.1 ? 'text-bad' : 'text-silver-400')}>{v == null ? '·' : fmtSg(v)}</span>
            </button>
          )
        })}
      </div>

      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold leading-tight text-white">Hole {raw.number}</h2>
          <p className="text-sm text-silver-400">Par {raw.par} · {scoreText(raw)}{raw.putts != null ? ` · ${raw.putts} putt${raw.putts === 1 ? '' : 's'}` : ''}</p>
        </div>
        {sg && (
          <div className="text-right">
            <div className={cx('tabular text-2xl font-bold leading-tight', sg.split.total >= 0.05 ? 'text-good' : sg.split.total <= -0.05 ? 'text-bad' : 'text-white')} data-testid="hole-sg">{fmtSg(sg.split.total, 2)}</div>
            <div className="text-[11px] text-silver-400">strokes gained</div>
          </div>
        )}
      </div>

      {placed.length > 0 ? (
        <CaddieMap
          key={idx}
          review
          hole={ch}
          units={units}
          player={null}
          from={null}
          target={null}
          onTarget={() => {}}
          shots={placed.map(r => ({ i: r.i, lat: r.shot.pos!.lat, lng: r.shot.pos!.lng, putt: r.shot.lie === 'G', label: r.shot.lie === 'G' ? showDist(r.shot, units) : r.shot.club ? clubLabel(bag, r.shot.club) : undefined, tone: tone(r.sg) }))}
          holedAt={holed && rows[rows.length - 1].shot.pos ? target : null}
          pin={raw.pin}
          upTo={mapAt}
          focus={row?.shot.lie === 'G' && row.shot.pos ? [...placed.filter(r => r.shot.lie === 'G').map(r => r.shot.pos!), ...(target ? [target] : [])] : null}
          picked={sel}
          onShotTap={show}
          placeMode={null}
          onPlace={() => {}}
          center={course?.center}
          pad={PAD}
          className="h-[52dvh] min-h-[340px] rounded-2xl"
        >
          <div className="absolute inset-x-2 bottom-5">{controls(true)}</div>
        </CaddieMap>
      ) : (
        <Card className="space-y-3 !p-3">
          <ShotStrip rows={rows} bag={bag} units={units} selected={sel} onSelect={show} upTo={t ?? undefined} />
          <div className="chrome-dark">{controls(false)}</div>
        </Card>
      )}

      <Card className="mt-3" >
        <div className="min-h-[7.25rem]" aria-live={playing ? 'off' : 'polite'}>
          {row ? (
            <ShotStory row={row} rows={rows} bag={bag} units={units} why={why ? whyText(why) : null} />
          ) : (
            <>
              {sg ? (
                <>
                  <p className="text-sm text-silver-300">Against {benchVs(bench)}, this hole {Math.abs(sg.split.total) < 0.05 ? 'was even' : sg.split.total > 0 ? <>gained <b className="text-good">{sg.split.total.toFixed(2)}</b> strokes</> : <>lost <b className="text-bad">{Math.abs(sg.split.total).toFixed(2)}</b> strokes</>}.</p>
                  <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
                    {SG_CATS.map(c => {
                      const used = sg.perShot.some(s => s.cat === c.id)
                      const v = sg.split[c.id]
                      return (
                        <div key={c.id}>
                          <dd className={cx('tabular text-lg font-bold', !used ? 'text-silver-500' : v >= 0.05 ? 'text-good' : v <= -0.05 ? 'text-bad' : 'text-white')}>{used ? fmtSg(v, 2) : '—'}</dd>
                          <dt className="text-[11px] leading-tight text-silver-400">{c.name}</dt>
                        </div>
                      )
                    })}
                  </dl>
                </>
              ) : (
                <p className="text-sm text-silver-400">
                  {raw.strokes == null ? 'No score on this hole yet, so there is no strokes gained.' : trackStrokes(h.track) !== raw.strokes ? `The shots add up to ${trackStrokes(h.track)} but the score is ${raw.strokes}, so strokes gained is left out.` : 'A distance is missing, so strokes gained is left out.'}
                </p>
              )}
              <p className="mt-3 text-xs text-silver-500">Tap a ball or a shot to see what it was worth.</p>
            </>
          )}
        </div>
      </Card>

      <ol className="mt-3 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900" aria-label={`Shots on hole ${raw.number}`}>
        {rows.map(r => (
          <li key={r.i}>
            <button type="button" aria-pressed={sel === r.i} onClick={() => show(sel === r.i && !playing ? null : r.i)} className={cx('flex min-h-13 w-full items-center gap-3 px-3.5 py-2 text-left', sel === r.i ? 'bg-ink-800' : 'active:bg-white/[0.03]')}>
              <span className="tabular grid size-7 shrink-0 place-items-center rounded-full bg-ink-700 text-xs font-bold text-white">{r.i + 1}</span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-sm font-semibold text-white">{r.shot.lie === 'G' ? 'Putt' : (clubName(bag, r.shot.club) ?? 'Shot')}<span className="font-medium text-silver-400"> · {lieName(r.shot.lie)}</span></span>
                <span className="tabular block truncate text-xs text-silver-400">{path(r, rows, units)}{r.shot.pen ? ` · +${r.shot.pen} penalty` : ''}</span>
              </span>
              <span className={cx('tabular shrink-0 text-sm font-bold', r.sg == null ? 'text-silver-500' : r.sg >= 0.1 ? 'text-good' : r.sg <= -0.1 ? 'text-bad' : 'text-silver-300')}>{r.sg == null ? '' : fmtSg(r.sg, 2)}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  )
}

const ease = (x: number) => 1 - (1 - x) ** 2

const path = (r: ShotRow, rows: ShotRow[], units: Units) => {
  const to = r.holed ? 'in the hole' : r.left != null ? toHole(r.left, rows[r.i + 1].shot.lie, units) : null
  return `${showDist(r.shot, units)}${to ? ` → ${to}` : ''}`
}

/** One shot in words: what it was, what came of it, what it was worth, and why. */
function ShotStory({ row: r, rows, bag, units, why }: { row: ShotRow; rows: ShotRow[]; bag: Club[]; units: Units; why: string | null }) {
  const after = rows[r.i + 1]?.shot
  const side = r.leg?.reliable ? sideText(r.leg.side, units) : null
  const deep = r.leg?.reliable && r.leg.deep != null && Math.abs(r.leg.deep) >= 3 ? `${formatDistance(Math.abs(r.leg.deep), units)} ${r.leg.deep > 0 ? 'long' : 'short'}` : null
  const strike = STRIKES.find(s => s.id === r.shot.strike)?.name
  const facts = [
    `${showDist(r.shot, units)} to the hole`,
    r.leg?.length != null && r.shot.lie !== 'G' ? `went ${formatDistance(r.leg.length, units)}` : null,
    deep, side,
    r.shot.pen ? `${r.shot.pen} penalty` : null,
    r.holed ? 'holed' : after?.dist != null ? `${showDist(after, units)} left${after.guess || after.lie === 'G' ? '' : `, ${lieName(after.lie).toLowerCase()}`}` : null,
    strike ? strike.toLowerCase() : null,
  ].filter(Boolean)
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-white">Shot {r.i + 1}: {r.shot.lie === 'G' ? 'putt' : `${clubName(bag, r.shot.club) ?? 'no club'}, ${lieName(r.shot.lie).toLowerCase()}`}</p>
          <p className="mt-0.5 text-sm text-silver-300">{facts.join(' · ')}</p>
        </div>
        {r.sg != null && <span className={cx('tabular shrink-0 text-2xl font-bold leading-none', r.sg >= 0.1 ? 'text-good' : r.sg <= -0.1 ? 'text-bad' : 'text-white')}>{fmtSg(r.sg, 2)}</span>}
      </div>
      {why && <p className="mt-2.5 border-t border-white/[0.06] pt-2.5 text-xs leading-relaxed text-silver-400">{why}</p>}
    </>
  )
}
