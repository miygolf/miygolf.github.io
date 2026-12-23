import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, Plus, Undo2 } from 'lucide-react'
import { distance, lieAt, lineLength } from '../lib/geo'
import { fromMetres, toMetres, unitShort } from '../lib/units'
import { benchVs, fmtSg, fromGreenUnit, greenUnit, holeSg, LIES, lieName, toGreenUnit, trackPutts, trackStrokes } from '../lib/sg'
import type { CourseHole, HoleScore, LatLng, Lie, TrackedShot, Units } from '../lib/types'
import { Button, cx, inputCls } from './ui'
import { useSgBench } from '../hooks/useSgBench'

const SHORT = { ott: 'Tee shot', app: 'Approach', arg: 'Short game', putt: 'Putt' } as const

/**
 * Shot-by-shot entry for one hole: where each shot was played from and how far from the hole.
 * Distances come only from what the player types, a real GPS mark, or the course map's hole line.
 */
export default function ShotTracker({
  hole,
  units,
  green,
  line,
  course,
  onChange,
}: {
  hole: HoleScore
  units: Units
  /** Middle of the green, when the course has one. */
  green: LatLng | null
  /** Tee-to-green line from the course map. */
  line?: LatLng[]
  /** The mapped hole, to tell what a GPS mark was lying in. */
  course?: CourseHole
  onChange: (patch: (h: HoleScore) => Partial<HoleScore>) => void
}) {
  const track = hole.track ?? []
  const n = track.length
  const [open, setOpen] = useState(n > 0)
  const prevLie = track[n - 1]?.lie
  // A GPS mark inside a mapped bunker, fairway or green tells the lie; otherwise start from the usual one.
  const gpsMark = hole.shots?.[n]
  const seen = gpsMark && n > 0 ? lieAt(gpsMark, course?.green, course?.features) : null
  const defaultLie: Lie = n === 0 ? 'T' : prevLie === 'G' ? 'G' : seen && seen !== 'T' ? seen : 'F'
  const [lie, setLie] = useState<Lie>(defaultLie)
  const [text, setText] = useState('')
  const [pen, setPen] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // A distance we really know for the next shot: its GPS mark to the green middle, or the mapped hole length for the tee shot.
  const mark = gpsMark
  const known: { m: number; from: string } | null =
    mark && green
      ? { m: distance(mark, green), from: `Filled in from your GPS mark ${n + 1} to the green middle.` }
      : n === 0 && lineLength(line)
        ? { m: lineLength(line)!, from: 'Hole length from the course map.' }
        : null

  const prefill = known ? String(Math.round(fromMetres(known.m, units))) : ''
  const fill = (l: Lie) => (l !== 'G' ? prefill : '')

  // New hole or a shot added/removed: start the form again with sensible defaults.
  useEffect(() => {
    setLie(defaultLie)
    setPen(false)
    setErr(null)
    setText(fill(defaultLie))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hole.number, n])

  // The course map can arrive after the screen: fill in the known distance then, unless the player already typed one.
  const last = useRef(prefill)
  useEffect(() => {
    if (lie !== 'G' && (text === '' || text === last.current)) setText(prefill)
    last.current = prefill
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill])

  const onGreen = lie === 'G'
  const unit = onGreen ? greenUnit(units) : unitShort(units)
  const [bench] = useSgBench()
  const sg = holeSg(hole, bench)
  const strokes = trackStrokes(track)
  const putts = trackPutts(track)

  const add = (e: FormEvent) => {
    e.preventDefault()
    const v = Number(text.replace(',', '.'))
    const max = onGreen ? (units === 'yards' ? 200 : 60) : units === 'yards' ? 700 : 640
    if (!text.trim() || !Number.isFinite(v) || v <= 0 || v > max) {
      setErr(`Enter the distance to the hole in ${unit === 'ft' ? 'feet' : unit === 'yd' ? 'yards' : 'metres'} (up to ${max}).`)
      return
    }
    const shot: TrackedShot = { lie, dist: Math.round((onGreen ? fromGreenUnit(v, units) : toMetres(v, units)) * 10) / 10 }
    if (pen) shot.pen = 1
    onChange(h => ({ track: [...(h.track ?? []), shot] }))
  }
  const removeLast = () => onChange(h => ({ track: (h.track ?? []).slice(0, -1) }))
  const useAsScore = () => onChange(() => ({ strokes, putts }))
  const showDist = (s: TrackedShot) =>
    s.lie === 'G' ? `${units === 'yards' ? Math.round(toGreenUnit(s.dist, units)) : toGreenUnit(s.dist, units).toFixed(1)} ${greenUnit(units)}` : `${Math.round(fromMetres(s.dist, units))} ${unitShort(units)}`

  return (
    <section className="rounded-2xl border border-white/10 bg-ink-900">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
        <span>
          <span className="block font-semibold text-white">Shot by shot</span>
          <span className="block text-xs text-silver-400">
            {n === 0 ? 'Optional · for strokes gained' : sg ? `${n} shot${n === 1 ? '' : 's'} · strokes gained ${fmtSg(sg.split.total)}` : `${n} shot${n === 1 ? '' : 's'} entered`}
          </span>
        </span>
        <ChevronDown className={cx('size-5 shrink-0 text-silver-400 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>

      {open && (
        <div className="space-y-3 border-t border-white/[0.06] px-4 pb-4 pt-3">
          {n === 0 && <p className="text-sm text-silver-400">For each shot, pick where you played it from and how far it was from the hole. The last shot is the one you holed.</p>}

          {n > 0 && (
            <ol className="space-y-1.5 text-sm" aria-label={`Shots on hole ${hole.number}`}>
              {track.map((s, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-silver-300">
                    <span className="inline-grid size-5 shrink-0 place-items-center rounded-full bg-white/[0.12] text-[11px] font-bold text-white">{i + 1}</span>
                    <span className="truncate">
                      {lieName(s.lie)} · <span className="tabular text-white">{showDist(s)}</span>
                      {s.pen ? <span className="ml-1.5 rounded bg-warn/15 px-1.5 py-0.5 text-[11px] font-semibold text-warn">+{s.pen} penalty</span> : null}
                    </span>
                  </span>
                  {sg && <span className="tabular shrink-0 text-xs text-silver-400">{SHORT[sg.perShot[i].cat]} <b className="text-white">{fmtSg(sg.perShot[i].sg, 2)}</b></span>}
                </li>
              ))}
            </ol>
          )}

          <form onSubmit={add} className="space-y-2.5 rounded-xl bg-ink-850 p-3">
            <div className="text-xs font-medium uppercase tracking-[0.14em] text-silver-400">Shot {n + 1} from</div>
            <div role="radiogroup" aria-label={`Shot ${n + 1} lie`} className="grid grid-cols-3 gap-1.5">
              {LIES.map(l => (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={lie === l.id}
                  aria-label={l.name}
                  onClick={() => {
                    if ((l.id === 'G') !== onGreen) setText(fill(l.id))
                    setLie(l.id)
                    setErr(null)
                  }}
                  className={cx('h-10 rounded-lg border text-sm font-semibold', lie === l.id ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-800 text-silver-100')}
                >
                  {l.short}
                </button>
              ))}
            </div>
            <label className="block">
              <span className="mb-1.5 block text-xs text-silver-400">Distance to the hole ({unit})</span>
              <span className="relative block">
                <input
                  className={cx(inputCls, 'pr-12')}
                  inputMode="decimal"
                  value={text}
                  onChange={e => {
                    setText(e.target.value)
                    setErr(null)
                  }}
                  placeholder={onGreen ? (units === 'yards' ? 'e.g. 12' : 'e.g. 3.5') : units === 'yards' ? 'e.g. 150' : 'e.g. 140'}
                  aria-invalid={!!err}
                  aria-describedby={`trk-hint-${hole.number}`}
                />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-silver-400">{unit}</span>
              </span>
              <span id={`trk-hint-${hole.number}`} className={cx('mt-1 block text-xs', err ? 'text-bad' : 'text-silver-500')}>
                {err ?? (!onGreen && known && text === prefill ? `${known.from} Change it if needed.` : onGreen ? (units === 'yards' ? 'A good guess is fine: one pace is about 2.5 ft.' : 'A good guess is fine: one pace is about 0.75 m.') : 'Your yardage or rangefinder number.')}
              </span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-silver-200">
              <input type="checkbox" checked={pen} onChange={e => setPen(e.target.checked)} className="size-5 accent-white" />
              Penalty after this shot (+1)
            </label>
            <Button type="submit" variant="primary" className="h-11 w-full">
              <Plus className="size-4" aria-hidden /> Add shot {n + 1}
            </Button>
          </form>

          {n > 0 && (
            <div aria-live="polite" className="space-y-2">
              {hole.strokes == null ? (
                <Fix text={`Holed out? These shots add up to ${strokes}${putts ? `, ${putts} putt${putts === 1 ? '' : 's'}` : ''}.`} button={`Use ${strokes} as my score`} onClick={useAsScore} />
              ) : strokes !== hole.strokes ? (
                <Fix text={`Your score is ${hole.strokes}, but these shots add up to ${strokes}. Add the missing shots, or fix the score.`} button={`Set score to ${strokes}`} onClick={useAsScore} />
              ) : hole.putts !== putts ? (
                <Fix text={hole.putts == null ? `No putts on the card yet. Shots from the green here: ${putts}.` : `Putts on the card: ${hole.putts}. Shots from the green here: ${putts}.`} button={`Set putts to ${putts}`} onClick={() => onChange(() => ({ putts }))} />
              ) : null}
              {sg && (
                <p className="text-sm text-silver-300">
                  Strokes gained on this hole: <b className="tabular text-white">{fmtSg(sg.split.total, 2)}</b>
                  <span className="text-silver-500"> vs {benchVs(bench)}</span>
                </p>
              )}
              <Button variant="ghost" className="h-10 w-full" onClick={removeLast}>
                <Undo2 className="size-4" aria-hidden /> Remove shot {n}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function Fix({ text, button, onClick }: { text: string; button: string; onClick: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/30 bg-warn/[0.06] px-3 py-2.5 text-sm text-silver-200">
      <span className="min-w-0 flex-1">{text}</span>
      <Button className="!h-9 shrink-0 !px-3 text-sm" onClick={onClick}>
        {button}
      </Button>
    </div>
  )
}
