import { useNavigate } from 'react-router-dom'
import { greenCenter } from '../lib/geo'
import { fit, toScreen } from '../lib/view'
import type { Course, LatLng } from '../lib/types'
import { BOOK } from './CaddieMap'

const W = 360
const ORDER = { fairway: 0, water: 1, tee: 2, bunker: 3 }

/** The whole course as a drawing, north up. Works without signal. A tap on a number opens that hole. */
export default function CourseOverview({ course, loop }: { course: Course; loop: string }) {
  const nav = useNavigate()
  const holes = course.loops.find(l => l.name === loop)?.holes.filter(h => h.line && h.line.length > 1) ?? []
  if (!holes.length) return null
  const all = holes.flatMap(h => [...h.line!, ...(h.green?.polygon ?? [])])
  // As tall as the course needs: measured once on a tall sheet, then drawn on one that fits.
  const pad = { top: 18, right: 18, bottom: 22, left: 18 }
  const wide = fit(all, 0, W, 2000, pad, 19)
  const ys = all.map(p => toScreen(wide, W, 2000)(p).y)
  const H = Math.round(Math.min(460, Math.max(150, Math.max(...ys) - Math.min(...ys) + 40)))
  const at = toScreen(fit(all, 0, W, H, pad, 19), W, H)
  const path = (ps: LatLng[], close = false) => ps.map((p, i) => `${i ? 'L' : 'M'}${at(p).x.toFixed(1)},${at(p).y.toFixed(1)}`).join('') + (close ? 'Z' : '')
  const shapes = [...new Map(holes.flatMap(h => h.features ?? []).map(f => [f.kind + JSON.stringify(f.poly), f])).values()].sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
  const open = (ref: number) => nav(`/gps?course=${course.id}&loop=${encodeURIComponent(loop)}&hole=${course.loops.find(l => l.name === loop)!.holes.findIndex(h => h.ref === ref) + 1}`)
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.07]" data-testid="course-overview">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full bg-[#3d7a45]" role="group" aria-label={`Map of ${loop === 'Main' ? 'the course' : loop}, ${holes.length} holes`}>
        {shapes.map((f, i) => <path key={i} d={path(f.poly, true)} fill={BOOK[f.kind]} />)}
        {holes.map(h => (
          <g key={h.ref}>
            <path d={path(h.line!)} fill="none" stroke="#fff" strokeOpacity={0.85} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
            {h.green?.polygon ? <path d={path(h.green.polygon, true)} fill={BOOK.green} stroke="#1d3d22" strokeWidth={0.8} /> : greenCenter(h.green) && <circle cx={at(greenCenter(h.green)!).x} cy={at(greenCenter(h.green)!).y} r={3.6} fill={BOOK.green} stroke="#1d3d22" strokeWidth={0.8} />}
          </g>
        ))}
        {holes.map(h => {
          // The number sits a little way down the hole, clear of the green before it.
          const [a, b] = [at(h.line![0]), at(h.line![1])]
          const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
          const k = Math.min(0.5, 12 / len)
          const c = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
          return (
            <g key={h.ref} role="link" tabIndex={0} aria-label={`Hole ${h.ref}`} className="cursor-pointer" onClick={() => open(h.ref)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(h.ref))}>
              <circle cx={c.x} cy={c.y} r={20} fill="transparent" />
              <circle cx={c.x} cy={c.y} r={9.5} fill="#0a0a0b" stroke="#fff" strokeWidth={1.2} />
              <text x={c.x} y={c.y + 3.8} fontSize={10.5} fontWeight={700} textAnchor="middle" fill="#fff">{h.ref}</text>
            </g>
          )
        })}
        {course.osm && holes.some(h => !h.own?.line || h.features?.some(f => !f.own)) && <text x={W - 5} y={H - 5} fontSize={7.5} textAnchor="end" fill="#fff" fillOpacity={0.85}>© OpenStreetMap contributors</text>}
      </svg>
    </div>
  )
}
