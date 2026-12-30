import { REFUND } from './pro'

/** The receipt of an NGShot Pro payment. The cloud gives every paid code a number (012_pro_receipts.sql); the paper is made here, on the phone. */
export interface Receipt {
  no: number
  amount: number
  payer: string | null
  email: string | null
  made: string
  stopped: string | null
  days: number
}

/** Who the money went to: the registered business (SSM), then how to reach it. */
export const SELLER = ['MIY GOLF TRADING', 'SSM NS0327967-T', 'WhatsApp 019-872 8829', 'shot.nusagolf.com']

export const receiptNo = (no: number) => 'NG-' + String(no).padStart(4, '0')
export const receiptDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
const money = (n: number) => 'RM ' + Number(n).toFixed(2)

/** Every word on the paper, in order. */
export function receiptWords(x: Receipt) {
  return {
    title: x.stopped ? 'Cancelled receipt' : 'Receipt',
    no: receiptNo(x.no),
    date: receiptDay(x.made),
    from: [x.payer, x.email].filter(Boolean) as string[],
    item: x.days === 365 ? 'NGShot Pro, one year' : `NGShot Pro, ${x.days} days`,
    amount: money(x.amount),
    foot: x.stopped ? `Cancelled on ${receiptDay(x.stopped)}. This receipt is no longer valid.` : 'Made by computer, so no signature is needed.',
    refund: x.stopped ? null : REFUND,
  }
}
export function receiptText(x: Receipt) {
  const w = receiptWords(x)
  return [`${w.title} ${w.no}`, w.date, SELLER.join(', '), w.from.length ? `Received from ${w.from.join(', ')}` : '', w.item, `Total paid ${w.amount}`, w.refund?.replace(/\.$/, ''), w.foot].filter(Boolean).join('. ')
}

const W = 1240
const H = 1754
const FONT = '"Geist Variable", system-ui, sans-serif'

/** Draws the paper (A5) on a canvas, so that names in any script print the same on screen and in the PDF. */
export async function drawReceipt(canvas: HTMLCanvasElement, x: Receipt) {
  canvas.width = W
  canvas.height = H
  const logo = new Image()
  logo.src = import.meta.env.BASE_URL + 'icons/icon-512.png'
  await Promise.all([logo.decode(), ...['400', '600', '700'].map(w => document.fonts.load(`${w} 40px "Geist Variable"`))].map(p => (p as Promise<unknown>).catch(() => {})))
  const c = canvas.getContext('2d')!
  const w = receiptWords(x)
  const L = 96
  const R = W - 96
  const ink = '#0a0a0b'
  const soft = '#5a5d64'
  const text = (s: string, px: number, y: number, size: number, o: { w?: number; color?: string; right?: boolean; max?: number } = {}) => {
    c.fillStyle = o.color ?? ink
    c.textAlign = o.right ? 'right' : 'left'
    const max = o.max ?? R - L
    let k = size
    c.font = `${o.w ?? 400} ${k}px ${FONT}`
    // Long names and emails get smaller first, and are only then cut.
    while (k > size * 0.65 && c.measureText(s).width > max) c.font = `${o.w ?? 400} ${--k}px ${FONT}`
    let out = s
    while (out.length > 3 && c.measureText(out).width > max) out = out.slice(0, -2).trimEnd() + '…'
    c.fillText(out, px, y)
  }
  const rule = (y: number, color = '#d9dbdf', width = 2) => {
    c.fillStyle = color
    c.fillRect(L, y, R - L, width)
  }
  c.fillStyle = '#fff'
  c.fillRect(0, 0, W, H)

  if (logo.naturalWidth) {
    c.save()
    c.beginPath()
    c.roundRect(L, 96, 132, 132, 30)
    c.clip()
    c.drawImage(logo, L, 96, 132, 132)
    c.restore()
  }
  text('NGShot', L + 164, 158, 54, { w: 700 })
  text('Golf GPS, scorecard and shot tracking', L + 164, 208, 30, { color: soft })
  rule(284, ink, 4)

  text(w.title, L, 402, 78, { w: 700, color: x.stopped ? '#a8322a' : ink })
  text('Receipt number', L, 490, 30, { color: soft })
  text(w.no, L, 540, 42, { w: 600 })
  text('Date', L + 540, 490, 30, { color: soft })
  text(w.date, L + 540, 540, 42, { w: 600 })

  text('Paid to', L, 652, 30, { color: soft })
  text(SELLER[0], L, 702, 38, { w: 600, max: 490 })
  SELLER.slice(1).forEach((s, i) => text(s, L, 750 + i * 44, 32, { max: 490 }))
  if (w.from.length) {
    text('Received from', L + 540, 652, 30, { color: soft })
    w.from.forEach((s, i) => text(s, L + 540, 702 + i * 48, i ? 32 : 38, { w: i ? 400 : 600, max: R - L - 540 }))
  }

  rule(910)
  text('Item', L, 966, 30, { color: soft })
  text('Amount', R, 966, 30, { color: soft, right: true })
  rule(994)
  text(w.item, L, 1066, 38, { max: 700 })
  text(w.amount, R, 1066, 38, { right: true })
  rule(1106)

  c.fillStyle = ink
  c.beginPath()
  c.roundRect(L, 1160, R - L, 150, 28)
  c.fill()
  text('Total paid', L + 44, 1250, 40, { color: '#d0d2d6' })
  text(w.amount, R - 44, 1254, 56, { w: 700, color: '#fff', right: true })
  if (x.stopped) {
    c.fillStyle = '#fff'
    c.font = `700 56px ${FONT}`
    const wide = c.measureText(w.amount).width
    c.fillRect(R - 44 - wide - 6, 1232, wide + 12, 5)
  }
  if (w.refund) text(w.refund, L, 1390, 34, { w: 600 })
  text(w.foot, L, w.refund ? 1444 : 1390, 30, { color: x.stopped ? '#a8322a' : soft })
}

/** A one-page A5 PDF around the drawn paper. */
export function receiptPdf(canvas: HTMLCanvasElement, title: string) {
  const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]), ch => ch.charCodeAt(0))
  return new Blob([pictureToPdf(jpeg, canvas.width, canvas.height, title)], { type: 'application/pdf' })
}
export function pictureToPdf(jpeg: Uint8Array, w: number, h: number, title: string) {
  const [pw, ph] = [419.53, 595.28]
  const draw = `q ${pw} 0 0 ${ph} 0 0 cm /P Do Q`
  const parts: (string | Uint8Array)[] = []
  const starts: number[] = []
  let at = 0
  const put = (p: string | Uint8Array) => {
    parts.push(p)
    at += p.length
  }
  const obj = (...body: (string | Uint8Array)[]) => {
    starts.push(at)
    put(`${starts.length} 0 obj\n`)
    body.forEach(put)
    put('\nendobj\n')
  }
  put('%PDF-1.4\n')
  obj('<< /Type /Catalog /Pages 2 0 R >>')
  obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /P 4 0 R >> >> /Contents 5 0 R >>`)
  obj(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream')
  obj(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
  obj(`<< /Title (${title.replace(/[^\w .-]/g, '')}) >>`)
  const xref = at
  put(`xref\n0 ${starts.length + 1}\n0000000000 65535 f \n${starts.map(s => String(s).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${starts.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  const out = new Uint8Array(at)
  let o = 0
  for (const p of parts) {
    out.set(typeof p === 'string' ? Uint8Array.from(p, ch => ch.charCodeAt(0)) : p, o)
    o += p.length
  }
  return out
}
