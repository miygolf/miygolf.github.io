import { holeGir, fmt, roundTotals } from './stats'
import { lines } from './games'
import type { HoleScore, Round } from './types'

export type CardFormat = 'story' | 'post' | 'overlay'
export const CARD_FORMATS: { value: CardFormat; label: string; note: string; w: number; h: number }[] = [
  { value: 'story', label: 'Story', note: '9:16 for TikTok, Reels and WhatsApp status', w: 1080, h: 1920 },
  { value: 'post', label: 'Post', note: '4:5 for Instagram and Facebook', w: 1080, h: 1350 },
  { value: 'overlay', label: 'Video overlay', note: '9:16 see-through PNG to lay over a video', w: 1080, h: 1920 },
]

/** The app's public address, printed on every picture. */
const ADDRESS = 'shot.nusagolf.com'
const INK = '#0a0a0b'
const FONT = '"Geist Variable", system-ui, sans-serif'

/** Draws a finished (or running) round as a picture. Everything on it comes from the scorecard. */
export async function drawCard(canvas: HTMLCanvasElement, r: Round, player: string, format: CardFormat) {
  const f = CARD_FORMATS.find(x => x.value === format)!
  canvas.width = f.w
  canvas.height = f.h
  await Promise.all(['400', '600', '800'].map(w => document.fonts.load(`${w} 40px "Geist Variable"`))).catch(() => {})
  const c = canvas.getContext('2d')!
  c.clearRect(0, 0, f.w, f.h)
  const over = format === 'overlay'
  const t = roundTotals(r)
  const M = 72

  if (!over) {
    const g = c.createRadialGradient(f.w, 0, 0, f.w, 0, f.h)
    g.addColorStop(0, '#2c2d34')
    g.addColorStop(0.45, '#141417')
    g.addColorStop(1, INK)
    c.fillStyle = g
    c.fillRect(0, 0, f.w, f.h)
    c.strokeStyle = 'rgba(255,255,255,.10)'
    c.lineWidth = 3
    for (const rad of [420, 560]) circle(c, f.w - 60, 80, rad)
  }

  const text = (s: string, x: number, y: number, size: number, o: { w?: number; color?: string; align?: CanvasTextAlign; max?: number; fit?: number; spacing?: string } = {}) => {
    c.font = `${o.w ?? 600} ${size}px ${FONT}`
    c.fillStyle = o.color ?? '#fff'
    c.textAlign = o.align ?? 'left'
    ;(c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = o.spacing ?? '0px'
    let out = s
    if (o.fit && o.max) for (let k = size; k > o.fit && c.measureText(out).width > o.max; k -= 2) c.font = `${o.w ?? 600} ${k}px ${FONT}`
    if (o.max) while (out.length > 3 && c.measureText(out).width > o.max) out = out.slice(0, -2).trimEnd() + '…'
    c.fillText(out, x, y)
    const w = c.measureText(out).width
    ;(c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '0px'
    return w
  }
  const date = new Date(r.playedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const nines = r.holes.length > 9 ? [r.holes.slice(0, 9), r.holes.slice(9)] : [r.holes]
  const gridH = nines.length * 218 + 24
  const mute = 'rgba(255,255,255,.62)'

  if (over) {
    // Lower third: panel only, the rest stays see-through for the video.
    const h = 250 + gridH
    const y = f.h - h - 300 // clear of the apps' own buttons and captions
    panel(c, 40, y, f.w - 80, h, 44, 'rgba(10,10,11,.86)')
    text(t.holesPlayed ? String(t.strokes) : '–', 92, y + 172, 150, { w: 800 })
    c.font = `800 150px ${FONT}`
    const sw = c.measureText(t.holesPlayed ? String(t.strokes) : '–').width
    text(t.holesPlayed ? fmt.toPar(t.toPar) : '', 92 + sw + 28, y + 172, 64, { w: 600, color: t.toPar <= 0 ? '#7ee2b8' : '#d9dade' })
    text(player || 'My round', f.w - 92, y + 100, 42, { align: 'right', max: 470, w: 700 })
    text(r.courseName, f.w - 92, y + 148, 32, { align: 'right', max: 500, fit: 22, color: mute, w: 500 })
    text('NGSHOT', f.w - 92, y + 190, 22, { align: 'right', color: mute, spacing: '6px' })
    grid(c, nines, 72, y + 232, f.w - 144, text)
    return
  }

  const post = format === 'post'
  let y = post ? 120 : 210
  text('FEEL THE MOTION', M, y, 26, { color: mute, spacing: '9px' })
  y += post ? 82 : 100
  text(r.courseName, M, y, 62, { w: 700, max: f.w - 2 * M, fit: 40 })
  y += 52
  text([player, date].filter(Boolean).join('  ·  '), M, y, 34, { color: mute, w: 500, max: f.w - 2 * M })

  y += post ? 240 : 340
  const big = post ? 270 : 350
  const w = text(t.holesPlayed ? String(t.strokes) : '–', M - 10, y, big, { w: 800 })
  if (t.holesPlayed) {
    text(fmt.toPar(t.toPar), M + w + 24, y - big * 0.32, 110, { w: 700, color: t.toPar <= 0 ? '#7ee2b8' : '#fff' })
    text(t.holesPlayed < r.holesCount ? `thru ${t.holesPlayed}` : `${r.holesCount} holes · par ${t.par}`, M + w + 28, y - 8, 36, { color: mute, w: 500 })
  }

  const me = lines(r)[0]
  const stats: [string, string][] = []
  if (t.fairways.of) stats.push([`${t.fairways.hit}/${t.fairways.of}`, 'Fairways'])
  if (t.gir.of) stats.push([`${t.gir.hit}/${t.gir.of}`, 'Greens'])
  if (t.putts != null) stats.push([String(t.putts), 'Putts'])
  if (r.game === 'stableford') stats.push([String(me.points), 'Points'])
  else if (r.playing) stats.push([String(me.net), 'Net'])
  const birdies = r.holes.filter(h => h.strokes != null && h.strokes < h.par).length
  if (stats.length < 4 && birdies) stats.push([String(birdies), birdies === 1 ? 'Birdie' : 'Birdies'])
  y += post ? 50 : 90
  const cols = stats.slice(0, 4)
  const gap = 20
  const cw = (f.w - 2 * M - gap * (cols.length - 1)) / Math.max(1, cols.length)
  cols.forEach(([v, l], i) => {
    const x = M + i * (cw + gap)
    panel(c, x, y, cw, 150, 28, 'rgba(255,255,255,.08)')
    text(v, x + cw / 2, y + 80, 58, { w: 700, align: 'center' })
    text(l, x + cw / 2, y + 122, 28, { w: 500, align: 'center', color: mute })
  })
  if (cols.length) y += 150

  y += post ? 34 : 60
  panel(c, M - 32, y, f.w - 2 * M + 64, gridH + 20, 36, 'rgba(255,255,255,.05)')
  grid(c, nines, M - 8, y + 22, f.w - 2 * M + 16, text)

  const base = f.h - (post ? 56 : 150)
  text('NGShot', M, base, 40, { w: 800 })
  text(ADDRESS, f.w - M, base, 30, { align: 'right', color: mute, w: 500 })
}

type Txt = (s: string, x: number, y: number, size: number, o?: { w?: number; color?: string; align?: CanvasTextAlign; max?: number; fit?: number; spacing?: string }) => number

function grid(c: CanvasRenderingContext2D, nines: HoleScore[][], x: number, y: number, w: number, text: Txt) {
  nines.forEach((hs, k) => {
    const top = y + k * 218
    const cell = w / (hs.length + 1.35)
    hs.forEach((h, i) => {
      const cx = x + cell * (i + 0.5)
      text(String(h.number), cx, top + 30, 24, { align: 'center', color: 'rgba(255,255,255,.55)', w: 500 })
      text(`P${h.par}`, cx, top + 62, 22, { align: 'center', color: 'rgba(255,255,255,.4)', w: 500 })
      const cy = top + 116
      const R = Math.min(35, cell * 0.42)
      if (h.strokes != null) {
        const d = h.strokes - h.par
        if (d <= -1) {
          c.fillStyle = '#7ee2b8'
          circle(c, cx, cy, R, true)
          if (d <= -2) {
            c.strokeStyle = '#7ee2b8'
            c.lineWidth = 3
            circle(c, cx, cy, R + 6)
          }
        } else if (d >= 1) {
          if (d >= 2) panel(c, cx - R + 2, cy - R + 2, 2 * R - 4, 2 * R - 4, 8, 'rgba(255,255,255,.2)')
          c.strokeStyle = 'rgba(255,255,255,.55)'
          c.lineWidth = 2.5
          c.strokeRect(cx - R + 2, cy - R + 2, 2 * R - 4, 2 * R - 4)
        }
        text(String(h.strokes), cx, cy + 14, 40, { align: 'center', w: 700, color: d <= -1 ? INK : '#fff' })
      } else text('–', cx, cy + 14, 40, { align: 'center', color: 'rgba(255,255,255,.35)' })
      const g = holeGir(h)
      if (g) {
        c.fillStyle = 'rgba(255,255,255,.7)'
        circle(c, cx, top + 172, 5, true)
      }
    })
    const sx = x + cell * (hs.length + 0.62)
    const played = hs.filter(h => h.strokes != null)
    text(nines.length === 1 ? 'TOT' : k ? 'IN' : 'OUT', sx, top + 30, 24, { align: 'center', color: 'rgba(255,255,255,.55)', w: 600 })
    text(played.length ? String(played.reduce((n, h) => n + h.strokes!, 0)) : '–', sx, top + 132, 50, { align: 'center', w: 800 })
  })
}

function circle(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill = false) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  if (fill) c.fill()
  else c.stroke()
}
function panel(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  c.fillStyle = fill
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}

/** Plain text for WhatsApp: result, stats and everyone in the flight. */
export function shareText(r: Round, player: string) {
  const t = roundTotals(r)
  const ls = lines(r, player || 'Me')
  const date = new Date(r.playedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const out = [`⛳ ${r.courseName}, ${date}`]
  if (ls.length > 1) {
    const pts = r.game === 'stableford'
    for (const l of ls.filter(x => x.thru).sort((a, b) => (pts ? b.points - a.points : a.netToPar - b.netToPar))) out.push(`${l.name}: ${l.gross}${l.hcp ? ` (net ${l.net})` : ''}${pts ? `, ${l.points} pts` : ''}`)
  } else if (t.holesPlayed) out.push(`${ls[0].name}: ${t.strokes} (${fmt.toPar(t.toPar)})${r.game === 'stableford' ? `, ${ls[0].points} pts` : ''}`)
  const bits = [t.fairways.of && `Fairways ${t.fairways.hit}/${t.fairways.of}`, t.gir.of && `greens ${t.gir.hit}/${t.gir.of}`, t.putts != null && `putts ${t.putts}`].filter(Boolean)
  if (bits.length) out.push(bits.join(', '))
  return out.join('\n')
}
