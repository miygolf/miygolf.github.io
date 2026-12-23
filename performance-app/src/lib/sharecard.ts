import { holeGir, fmt, roundTotals } from './stats'
import { gameName, lines, ranking, skins, standing } from './games'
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
  const flight = !!r.partners?.length // needs room for the results
  let y = post ? (flight ? 92 : 120) : flight ? 150 : 210
  text('FEEL THE MOTION', M, y, 26, { color: mute, spacing: '9px' })
  y += post ? 82 : 100
  text(r.courseName, M, y, 62, { w: 700, max: f.w - 2 * M, fit: 34 })
  y += 52
  text([player, date].filter(Boolean).join('  ·  '), M, y, 34, { color: mute, w: 500, max: f.w - 2 * M })

  y += post ? (flight ? 224 : 240) : flight ? 310 : 340
  const big = post ? 270 : 350
  const w = text(t.holesPlayed ? String(t.strokes) : '–', M - 10, y, big, { w: 800 })
  if (t.holesPlayed) {
    text(fmt.toPar(t.toPar), M + w + 24, y - big * 0.32, 110, { w: 700, color: t.toPar <= 0 ? '#7ee2b8' : '#fff' })
    text(t.picked ? `${t.holesPlayed} holes, ${t.picked} picked up` : t.holesPlayed < r.holesCount ? `thru ${t.holesPlayed}` : `${r.holesCount} holes · par ${t.par}`, M + w + 28, y - 8, 36, { color: mute, w: 500 })
  }

  const me = lines(r)[0]
  const stats: [string, string][] = []
  if (t.fairways.of) stats.push([`${t.fairways.hit}/${t.fairways.of}`, 'Fairways'])
  if (t.gir.of) stats.push([`${t.gir.hit}/${t.gir.of}`, 'Greens'])
  if (t.putts != null) stats.push([String(t.putts), 'Putts'])
  if (r.game === 'stableford') stats.push([String(me.points), 'Points'])
  else if (r.playing && !t.picked) stats.push([String(me.net), 'Net'])
  const birdies = r.holes.filter(h => h.strokes != null && h.strokes < h.par).length
  if (stats.length < 4 && birdies) stats.push([String(birdies), birdies === 1 ? 'Birdie' : 'Birdies'])
  y += post ? (flight ? 40 : 50) : flight ? 60 : 90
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

  y += post ? (flight ? 26 : 34) : flight ? 36 : 60
  panel(c, M - 32, y, f.w - 2 * M + 64, gridH + 20, 36, 'rgba(255,255,255,.05)')
  grid(c, nines, M - 8, y + 22, f.w - 2 * M + 16, text)

  y += gridH + 20
  const base = f.h - (post ? 56 : 150)
  // The flight: who won, and everyone's result. A story has room for the whole table, a post for one line.
  const won = r.partners?.length ? standing(r, player.split(/\s+/)[0] || 'Me') : null
  if (won) {
    const room = base - 70 - y
    const rows = ranking(r, player.split(/\s+/)[0] || 'Me').filter(x => x.l.thru)
    const table = room >= 90 + rows.length * 62
    y += table ? 74 : Math.min(62, room)
    if (room >= 40) text(`${gameName(r.game)} · ${won}`, M, y, 38, { w: 700, max: f.w - 2 * M, fit: 24 })
    if (table)
      for (const x of rows) {
        y += 62
        text(x.l.name, M, y, 34, { w: 500, max: 420 })
        text(result(r, x), f.w - M, y, 34, { align: 'right', w: 600, color: 'rgba(255,255,255,.85)' })
      }
  }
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
      } else if (h.picked) text('PU', cx, cy + 10, 26, { align: 'center', w: 700, color: 'rgba(255,255,255,.6)' })
      else text('–', cx, cy + 14, 40, { align: 'center', color: 'rgba(255,255,255,.35)' })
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

/** One player's result in the words of the game: "84 (net 66)", "36 pts", "5 skins". */
function result(r: Round, { l, i, nr }: ReturnType<typeof ranking>[number]) {
  const short = r.status === 'complete' && l.thru < r.holesCount ? ` thru ${l.thru}` : ''
  const up = l.up ? `, picked up ${l.up}` : ''
  const gross = nr && l.up ? `no card${up}` : `${l.gross}${l.hcp && !l.up ? ` (net ${l.net})` : ''}${up}${short}`
  if (r.game === 'stableford') return `${gross}, ${l.points} pts`
  if (r.game === 'skins' && r.partners?.length) {
    const n = skins(r).won[i]
    return `${gross}, ${n} skin${n === 1 ? '' : 's'}`
  }
  return gross
}

/** Plain text for WhatsApp: who won, stats and everyone in the flight. */
export function shareText(r: Round, player: string) {
  const t = roundTotals(r)
  const me = player || 'Me'
  const order = ranking(r, me).filter(x => x.l.thru)
  const date = new Date(r.playedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const out = [`⛳ ${r.courseName}, ${date}`]
  if (r.partners?.length) {
    const won = standing(r, me)
    if (won) out.push(`🏆 ${gameName(r.game)} · ${won}`)
    for (const x of order) out.push(`${x.l.name}: ${result(r, x)}`)
  } else if (t.holesPlayed) out.push(`${me}: ${t.strokes} (${fmt.toPar(t.toPar)})${t.picked ? `, picked up ${t.picked}` : t.holesPlayed < r.holesCount ? ` thru ${t.holesPlayed}` : ''}${r.game === 'stableford' ? `, ${order[0].l.points} pts` : ''}`)
  const bits = [t.fairways.of && `Fairways ${t.fairways.hit}/${t.fairways.of}`, t.gir.of && `greens ${t.gir.hit}/${t.gir.of}`, t.putts != null && `putts ${t.putts}${t.puttHoles < t.holesPlayed ? ` on ${t.puttHoles} holes` : ''}`].filter(Boolean)
  if (bits.length) out.push(bits.join(', '))
  return out.join('\n')
}
