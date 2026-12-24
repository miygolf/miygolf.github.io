import { FAULTS } from '../analysis/faults.ts'
import { CLUBS } from '../analysis/measures.ts'
import { scoreWord } from '../analysis/score.ts'
import type { Fault, Swing } from '../analysis/types.ts'
import { cropOf, overlay } from '../ui/SwingPlayer.tsx'

/** One picture to send: the swing at the moment that matters, and the score. */
export async function shareCard(s: Swing, f?: Fault) {
  const W = 1080, H = 1350, cv = document.createElement('canvas'), i = s.pos[f?.at ?? 'top']; cv.width = W; cv.height = H
  const c = cv.getContext('2d')!, img = await createImageBitmap(s.frames[i].b!), crop = cropOf(s), h = 1010, w = Math.min(W, h * crop.w), x = (W - w) / 2
  c.fillStyle = '#0a0b0c'; c.fillRect(0, 0, W, H)
  c.drawImage(img, crop.x * img.height, 0, crop.w * img.height, img.height, x, 0, w, h)
  c.save(); c.beginPath(); c.rect(x, 0, w, h); c.clip(); c.translate(x, 0); overlay(c, s, i, h, crop.x, { body: true, guides: false, path: false }, [], [], []); c.restore()
  const font = (z: number, wt: number) => `${wt} ${z}px "Archivo Variable", sans-serif`
  c.fillStyle = '#f4f6f7'; c.textBaseline = 'alphabetic'; c.font = font(230, 700); const sc = s.report.score === null ? '–' : String(s.report.score); c.fillText(sc, 54, 1230); const nx = 54 + c.measureText(sc).width + 40
  c.font = font(50, 700); c.fillText(`${CLUBS[s.club]}. ${s.report.score === null ? 'Not scored' : scoreWord(s.report.score)}`, nx, 1130)
  c.fillStyle = '#c6f135'; c.font = font(40, 600); c.fillText(f ? `Fix first: ${FAULTS[f.id].name}` : 'No clear fault from this angle', nx, 1192, W - nx - 40)
  c.fillStyle = '#8a929a'; c.font = font(30, 500); c.fillText((s.demo ? 'SAMPLE.  ' : '') + 'Iqbal Yusoff, personal golf coach   miygolf.github.io/coach', 54, 1306, W - 108)
  const blob = await new Promise<Blob>(r => cv.toBlob(b => r(b!), 'image/jpeg', 0.9)), file = new File([blob], 'my-swing.jpg', { type: 'image/jpeg' })
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text: 'My swing score from miygolf.github.io/coach' }) } catch (e) { if ((e as Error).name !== 'AbortError') throw e } return }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'my-swing.jpg'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
