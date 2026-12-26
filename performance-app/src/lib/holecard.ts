import { CARD_FORMATS, type CardFormat } from './sharecard'
import { clubLabel, clubName } from './clubs'
import { greenCenter } from './geo'
import { fmtSg, holeSg, type Bench } from './sg'
import { findHole, readHole, shotsOf, type ShotRow } from './shots'
import { showDist, toHole } from './shotwords'
import { fmt } from './stats'
import { fit, toScreen, type Pt } from './view'
import type { Club, Course, LatLng, Round, Units } from './types'

/** Earth tones: soil, sand, moss and clay. The hole is drawn as a page from a yardage book. */
const C = { soil: '#241c14', loam: '#3b2e20', sand: '#ecdcbc', wheat: '#cdb488', moss: '#7c8a4e', deep: '#4c5a30', green: '#a9b86a', water: '#6f94a0', bunker: '#e9d3a2', clay: '#d0703f', cream: '#fbf4e4' }
const FONT = '"Geist Variable", system-ui, sans-serif'
const ADDRESS = 'shot.nusagolf.com'

export interface HoleCard {
  round: Round
  hole: number
  course?: Course
  bag: Club[]
  units: Units
  bench: Bench
  player: string
}

const NAMES: Record<string, string> = { '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', '0': 'Par', '1': 'Bogey', '2': 'Double bogey' }
const scoreName = (strokes: number, par: number) => (strokes === 1 ? 'Hole in one' : (NAMES[String(strokes - par)] ?? fmt.toPar(strokes - par)))

const load = (src: string) =>
  new Promise<HTMLImageElement | null>(res => {
    const i = new Image()
    i.onload = () => res(i)
    i.onerror = () => res(null)
    i.src = src
  })

const parts = (o: HoleCard) => {
  const raw = o.round.holes[o.hole]
  const ch = findHole(o.course, raw)
  const h = { ...raw, track: shotsOf(raw, ch), shots: [] }
  return { h, ch, rows: readHole(h, ch, o.bench), sg: holeSg(h, o.bench) }
}

/** One hole as a picture: the shots on the hole, what they were, and the score. */
export async function drawHole(canvas: HTMLCanvasElement, o: HoleCard, format: CardFormat) {
  const f = CARD_FORMATS.find(x => x.value === format)!
  const [logo] = await Promise.all([load(import.meta.env.BASE_URL + 'icons/logo.png'), ...['500', '700', '800'].map(w => document.fonts.load(`${w} 40px "Geist Variable"`).catch(() => null))])
  canvas.width = f.w
  canvas.height = f.h
  const c = canvas.getContext('2d')!
  c.clearRect(0, 0, f.w, f.h)
  const { h, ch, rows, sg } = parts(o)
  const over = format === 'overlay'
  const post = format === 'post'
  const M = 72

  const text = (s: string, x: number, y: number, size: number, p: { w?: number; color?: string; align?: CanvasTextAlign; max?: number; spacing?: string } = {}) => {
    const k = c as CanvasRenderingContext2D & { letterSpacing?: string }
    c.fillStyle = p.color ?? C.cream
    c.textAlign = p.align ?? 'left'
    k.letterSpacing = p.spacing ?? '0px'
    let px = size
    do c.font = `${p.w ?? 600} ${px}px ${FONT}`
    while (p.max && c.measureText(s).width > p.max && (px -= 2) > size * 0.6)
    let out = s
    while (p.max && out.length > 3 && c.measureText(out).width > p.max) out = out.slice(0, -2).trimEnd() + '…'
    c.fillText(out, x, y)
    const w = c.measureText(out).width
    k.letterSpacing = '0px'
    return w
  }
  const box = (x: number, y: number, w: number, hh: number, r: number, fill: string) => {
    c.fillStyle = fill
    c.beginPath()
    c.roundRect(x, y, w, hh, r)
    c.fill()
  }
  const brand = (x: number, y: number, right: number) => {
    if (logo) c.drawImage(logo, x, y - 52, 72, 72)
    text('NGShot', x + (logo ? 90 : 0), y, 42, { w: 800 })
    text(ADDRESS, right, y, 30, { align: 'right', color: C.wheat, w: 500 })
  }

  const result = h.strokes == null ? (h.picked ? 'Picked up' : 'In play') : scoreName(h.strokes, h.par)
  const date = new Date(o.round.playedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

  if (over) {
    // Lower third only: the video stays free above it, and it sits clear of the apps' own buttons.
    const hh = 560
    const y = f.h - hh - 300
    box(40, y, f.w - 80, hh, 44, 'rgba(36,28,20,.9)')
    text(`Hole ${h.number} · Par ${h.par}`, 92, y + 78, 36, { color: C.wheat, w: 600 })
    text(result, 92, y + 158, 80, { w: 800, max: 620 })
    if (h.strokes != null) text(String(h.strokes), f.w - 92, y + 158, 120, { w: 800, align: 'right' })
    arcs(c, rows, o, { x: 92, y: y + 200, w: f.w - 184, h: 230 }, text)
    brand(92, y + hh - 44, f.w - 92)
    return
  }

  const g = c.createLinearGradient(0, 0, f.w * 0.4, f.h)
  g.addColorStop(0, C.loam)
  g.addColorStop(1, C.soil)
  c.fillStyle = g
  c.fillRect(0, 0, f.w, f.h)
  // Contour lines, like the land on a map.
  c.strokeStyle = 'rgba(236,220,188,.07)'
  c.lineWidth = 3
  for (let r = 220; r < 1500; r += 96) {
    c.beginPath()
    c.ellipse(f.w * 0.96, f.h * 0.2, r, r * 0.74, 0.5, 0, Math.PI * 2)
    c.stroke()
  }

  let y = post ? 108 : 190
  text(o.round.courseName.toUpperCase(), M, y, 27, { color: C.wheat, spacing: '4px', max: f.w - 2 * M - 40 })
  y += post ? 110 : 130
  text(result, M, y, post ? 108 : 128, { w: 800, max: 640 })
  if (h.strokes != null) text(String(h.strokes), f.w - M, y, post ? 150 : 180, { w: 800, align: 'right', color: C.sand })
  y += 58
  const len = rows[0]?.shot.lie === 'T' && rows[0].shot.dist != null ? ` · ${showDist(rows[0].shot, o.units)}` : ''
  text(`Hole ${h.number} · Par ${h.par}${len}`, M, y, 38, { w: 600, color: C.sand })

  const base = f.h - (post ? 62 : 150)
  const top = y + 46
  const bottom = base - 128
  const placed = rows.filter(r => r.shot.pos)
  const listW = 372
  const listed = rows.slice(0, post ? 8 : 10)
  if (placed.length > 1) {
    const w = f.w - 2 * M - listW - 28
    plan(c, { rows, placed, ch, pin: h.pin ?? greenCenter(ch?.green) ?? null, o, text, box }, { x: M, y: top, w, h: bottom - top })
    list(f.w - M - listW, top, listW, Math.min(132, (bottom - top) / Math.max(4, listed.length)))
  } else {
    arcs(c, rows, o, { x: M, y: top + 20, w: f.w - 2 * M, h: 360 }, text)
    list(M, top + 420, f.w - 2 * M, Math.min(116, (bottom - top - 420) / Math.max(1, listed.length)))
  }
  text([o.player, date].filter(Boolean).join('  ·  '), M, base - 74 + (post ? 6 : 0), 28, { color: C.wheat, w: 500, max: f.w - 2 * M - (sg ? 330 : 0) })
  if (sg) text(`${fmtSg(sg.split.total, 2)} strokes gained`, f.w - M, base - 74 + (post ? 6 : 0), 28, { align: 'right', w: 700, color: C.sand })
  brand(M, base, f.w - M)

  function list(x: number, ly: number, w: number, step: number) {
    listed.forEach((r, i) => {
      const yy = ly + i * step
      box(x, yy, w, step - 12, 22, 'rgba(236,220,188,.09)')
      const mid = yy + (step - 12) / 2
      c.fillStyle = C.clay
      c.beginPath()
      c.arc(x + 44, mid, 23, 0, Math.PI * 2)
      c.fill()
      text(String(r.i + 1), x + 44, mid + 9, 26, { align: 'center', w: 800 })
      const two = step > 88
      text(r.shot.lie === 'G' ? 'Putt' : (clubName(o.bag, r.shot.club) ?? 'Shot'), x + 84, two ? mid - 4 : mid + 10, 31, { w: 700, max: w - (two ? 100 : 230) })
      const end = r.holed ? 'in the hole' : r.left != null ? toHole(r.left, rows[r.i + 1].shot.lie, o.units) : null
      const line = `${showDist(r.shot, o.units)}${end ? ` → ${end}` : ''}${r.shot.pen ? ` · +${r.shot.pen}` : ''}`
      text(line, two ? x + 84 : x + w - 24, two ? mid + 32 : mid + 10, 26, { color: C.wheat, w: 500, align: two ? 'left' : 'right', max: w - 100 })
    })
  }
}

type Txt = (s: string, x: number, y: number, size: number, p?: { w?: number; color?: string; align?: CanvasTextAlign; max?: number; spacing?: string }) => number
interface Box { x: number; y: number; w: number; h: number }

/** The hole from above, tee at the bottom. */
function plan(c: CanvasRenderingContext2D, d: { rows: ShotRow[]; placed: ShotRow[]; ch: ReturnType<typeof findHole>; pin: LatLng | null; o: HoleCard; text: Txt; box: (x: number, y: number, w: number, h: number, r: number, fill: string) => void }, b: Box) {
  const start = d.placed[0].shot.pos!
  const end = d.pin ?? d.placed[d.placed.length - 1].shot.pos!
  const up = (() => {
    const r = Math.PI / 180
    return (Math.atan2(Math.sin((end.lng - start.lng) * r) * Math.cos(end.lat * r), Math.cos(start.lat * r) * Math.sin(end.lat * r) - Math.sin(start.lat * r) * Math.cos(end.lat * r) * Math.cos((end.lng - start.lng) * r)) * 180) / Math.PI
  })()
  const pts = [...d.placed.map(r => r.shot.pos!), ...(d.pin ? [d.pin] : []), ...(d.ch?.green?.polygon ?? [])]
  const v = fit(pts, up, b.w, b.h, { top: 90, right: 80, bottom: 70, left: 80 }, 21)
  const on = toScreen(v, b.w, b.h)
  const at = (p: LatLng): Pt => ({ x: on(p).x + b.x, y: on(p).y + b.y })
  const shape = (poly: LatLng[], fill: string, stroke?: string) => {
    c.beginPath()
    poly.forEach((p, i) => (i ? c.lineTo(at(p).x, at(p).y) : c.moveTo(at(p).x, at(p).y)))
    c.closePath()
    c.fillStyle = fill
    c.fill()
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = 3
      c.stroke()
    }
  }
  c.save()
  c.beginPath()
  c.roundRect(b.x, b.y, b.w, b.h, 34)
  c.clip()
  c.fillStyle = C.deep
  c.fillRect(b.x, b.y, b.w, b.h)
  const order = { fairway: 0, water: 1, tee: 2, bunker: 3 }
  const fills = { fairway: C.moss, water: C.water, tee: C.moss, bunker: C.bunker }
  for (const f of (d.ch?.features ?? []).slice().sort((x, y) => order[x.kind] - order[y.kind])) shape(f.poly, fills[f.kind])
  if (d.ch?.green?.polygon) shape(d.ch.green.polygon, C.green, 'rgba(251,244,228,.7)')

  const chain = [...d.placed.map(r => ({ p: at(r.shot.pos!), r })), ...(d.rows[d.rows.length - 1].holed && d.pin ? [{ p: at(d.pin), r: null }] : [])]
  const tags: { x: number; y: number; s: string }[] = []
  for (let i = 0; i < chain.length - 1; i++) {
    const { p, r } = chain[i]
    const q = chain[i + 1].p
    const putt = r!.shot.lie === 'G'
    const k = putt ? 0 : 0.16
    const m = { x: (p.x + q.x) / 2 + (p.y - q.y) * k, y: (p.y + q.y) / 2 + (q.x - p.x) * k }
    c.beginPath()
    c.moveTo(p.x, p.y)
    c.quadraticCurveTo(m.x, m.y, q.x, q.y)
    c.strokeStyle = 'rgba(36,28,20,.55)'
    c.lineWidth = 13
    c.lineCap = 'round'
    c.stroke()
    c.strokeStyle = C.cream
    c.lineWidth = 6
    c.stroke()
    const s = r!.shot.club && !putt ? clubLabel(d.o.bag, r!.shot.club) : ''
    if (s && Math.hypot(p.x - q.x, p.y - q.y) > 110) tags.push({ x: (p.x + 2 * m.x + q.x) / 4, y: (p.y + 2 * m.y + q.y) / 4, s })
  }
  if (d.pin) {
    const p = at(d.pin)
    c.strokeStyle = C.cream
    c.lineWidth = 6
    c.beginPath()
    c.moveTo(p.x, p.y)
    c.lineTo(p.x, p.y - 74)
    c.stroke()
    c.fillStyle = C.clay
    c.beginPath()
    c.moveTo(p.x, p.y - 74)
    c.lineTo(p.x + 46, p.y - 58)
    c.lineTo(p.x, p.y - 42)
    c.fill()
  }
  // Putts lie on top of each other at this size: the first is enough, the list has them all.
  let seen: Pt[] = []
  for (const { p, r } of chain) {
    if (!r || seen.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 34)) continue
    seen = [...seen, p]
    c.fillStyle = C.clay
    c.strokeStyle = C.cream
    c.lineWidth = 5
    c.beginPath()
    c.arc(p.x, p.y, 23, 0, Math.PI * 2)
    c.fill()
    c.stroke()
    d.text(String(r.i + 1), p.x, p.y + 9, 26, { align: 'center', w: 800 })
  }
  for (const t of tags) {
    const w = 40 + t.s.length * 19
    d.box(t.x - w / 2, t.y - 26, w, 52, 26, C.soil)
    d.text(t.s, t.x, t.y + 11, 30, { align: 'center', w: 700 })
  }
  // Their licence asks for the name wherever the map is shown.
  if (d.o.course?.source === 'osm' && (d.ch?.green?.polygon || d.ch?.features?.length)) d.text('Map © OpenStreetMap', b.x + b.w - 20, b.y + b.h - 18, 19, { align: 'right', w: 500, color: 'rgba(251,244,228,.75)' })
  c.restore()
}

/** The hole from the side, for shots without a place on the map. A sketch, not to scale. */
function arcs(c: CanvasRenderingContext2D, rows: ShotRow[], o: HoleCard, b: Box, text: Txt) {
  const known = rows.filter(r => r.shot.dist != null)
  if (!known.length) return
  const ground = b.y + b.h - 40
  const max = Math.max(...known.map(r => r.shot.dist!))
  const x0 = b.x + 26
  const x1 = b.x + b.w - 50
  const gap = Math.min(58, (x1 - x0) / known.length)
  const x = known.map(r => x0 + (1 - Math.sqrt(r.shot.dist! / max)) * (x1 - x0))
  for (let i = x.length - 1; i >= 0; i--) x[i] = Math.min(x[i], (i === x.length - 1 ? x1 : x[i + 1]) - gap)
  if (x[0] < x0) {
    const k = (x1 - gap - x0) / Math.max(1, x[x.length - 1] - x[0])
    const from = x[0]
    x.forEach((v, i) => (x[i] = x0 + (v - from) * k))
  }
  c.strokeStyle = 'rgba(236,220,188,.35)'
  c.lineWidth = 3
  c.beginPath()
  c.moveTo(b.x, ground)
  c.lineTo(b.x + b.w, ground)
  c.stroke()
  c.strokeStyle = C.cream
  c.lineWidth = 5
  c.beginPath()
  c.moveTo(x1, ground)
  c.lineTo(x1, ground - 92)
  c.stroke()
  c.fillStyle = C.clay
  c.beginPath()
  c.moveTo(x1, ground - 92)
  c.lineTo(x1 + 48, ground - 74)
  c.lineTo(x1, ground - 56)
  c.fill()
  known.forEach((r, i) => {
    const end = known[i + 1] ? x[i + 1] : r.holed ? x1 : null
    if (end == null) return
    const putt = r.shot.lie === 'G'
    const high = putt ? 0 : Math.min(b.h - 100, 26 + (end - x[i]) * 0.36)
    c.beginPath()
    c.setLineDash(putt ? [4, 14] : [])
    c.moveTo(x[i], ground)
    c.quadraticCurveTo((x[i] + end) / 2, ground - high * 2, end, ground)
    c.strokeStyle = C.sand
    c.lineWidth = 6
    c.lineCap = 'round'
    c.stroke()
    c.setLineDash([])
    if (!putt && r.shot.club && end - x[i] > 90) text(clubLabel(o.bag, r.shot.club), (x[i] + end) / 2, ground - high - 16, 30, { align: 'center', w: 700 })
  })
  known.forEach((r, i) => {
    c.fillStyle = C.clay
    c.strokeStyle = C.cream
    c.lineWidth = 4
    c.beginPath()
    c.arc(x[i], ground, 23, 0, Math.PI * 2)
    c.fill()
    c.stroke()
    text(String(r.i + 1), x[i], ground + 9, 25, { align: 'center', w: 800 })
  })
}

/** The same hole as plain text. */
export function holeText(o: HoleCard) {
  const { h, rows, sg } = parts(o)
  const out = [`⛳ ${o.round.courseName}, hole ${h.number}, par ${h.par}${h.strokes == null ? '' : `: ${h.strokes} (${scoreName(h.strokes, h.par).toLowerCase()})`}`]
  for (const r of rows) {
    const end = r.holed ? 'in the hole' : r.left != null ? toHole(r.left, rows[r.i + 1].shot.lie, o.units) : null
    out.push(`${r.i + 1}. ${r.shot.lie === 'G' ? 'Putt' : (clubName(o.bag, r.shot.club) ?? 'Shot')}, ${showDist(r.shot, o.units)}${end ? ` → ${end}` : ''}${r.shot.pen ? ` (+${r.shot.pen} penalty)` : ''}`)
  }
  if (sg) out.push(`Strokes gained ${fmtSg(sg.split.total, 2)}`)
  return out.join('\n')
}
