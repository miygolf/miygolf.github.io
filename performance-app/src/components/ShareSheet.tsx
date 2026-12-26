import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, MessageCircle, Share2 } from 'lucide-react'
import { CARD_FORMATS, drawCard, shareText, type CardFormat } from '../lib/sharecard'
import { drawHole, holeText, type HoleCard } from '../lib/holecard'
import { localDay, saveFile } from '../lib/backup'
import type { Round } from '../lib/types'
import Sheet from './Sheet'
import { Button, Notice, Segmented } from './ui'

/** The round as a picture (story, post, or a see-through layer for video) and as plain text. */
export default function ShareSheet({ round, player, onClose }: { round: Round; player: string; onClose: () => void }) {
  const draw = useCallback((c: HTMLCanvasElement, f: CardFormat) => drawCard(c, round, player, f), [round, player])
  return <PictureSheet title="Share this round" name={`ngshot-${localDay(round.playedAt)}`} caption={round.courseName} text={shareText(round, player)} draw={draw} onClose={onClose} />
}

/** One hole, shot by shot. */
export function HoleShareSheet({ onClose, ...card }: HoleCard & { onClose: () => void }) {
  const { round, hole, course, bag, units, bench, player } = card
  const draw = useCallback((c: HTMLCanvasElement, f: CardFormat) => drawHole(c, { round, hole, course, bag, units, bench, player }, f), [round, hole, course, bag, units, bench, player])
  return <PictureSheet title={`Share hole ${round.holes[hole].number}`} name={`ngshot-${localDay(round.playedAt)}-hole-${round.holes[hole].number}`} caption={round.courseName} text={holeText(card)} draw={draw} onClose={onClose} />
}

/** `draw` must stay the same function while nothing changes: a new one draws the picture again. */
function PictureSheet({ title, name, caption, text, draw, onClose }: { title: string; name: string; caption: string; text: string; draw: (c: HTMLCanvasElement, f: CardFormat) => Promise<void>; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [format, setFormat] = useState<CardFormat>('story')
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [ready, setReady] = useState(false)
  const f = CARD_FORMATS.find(x => x.value === format)!

  useEffect(() => {
    let on = true
    setReady(false)
    void draw(canvas.current!, format).then(() => on && setReady(true))
    return () => {
      on = false
    }
  }, [draw, format])

  const picture = async () => {
    const blob = await new Promise<Blob | null>(res => canvas.current!.toBlob(res, 'image/png'))
    if (!blob) return setMsg({ tone: 'error', text: 'The picture could not be made on this phone.' })
    const how = await saveFile(blob, `${name}-${format}.png`, caption)
    if (how === 'saved') setMsg({ tone: 'success', text: 'Picture saved to your downloads.' })
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setMsg({ tone: 'success', text: 'Copied. Paste it anywhere.' })
    } catch {
      setMsg({ tone: 'error', text: 'Copying is blocked here. Press and hold the text to copy it.' })
    }
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <Segmented<CardFormat> label="Picture" value={format} onChange={setFormat} options={CARD_FORMATS.map(x => ({ value: x.value, label: x.label }))} />
      <p className="mt-1.5 text-xs text-silver-500">{f.note}</p>
      <div className="mt-3 grid place-items-center rounded-2xl p-3" style={{ background: format === 'overlay' ? 'repeating-conic-gradient(#8a8d94 0 25%, #a9acb3 0 50%) 0 0/20px 20px' : 'var(--color-ink-800)' }}>
        <canvas ref={canvas} className="h-[46dvh] max-h-[460px] w-auto rounded-xl" style={{ aspectRatio: `${f.w}/${f.h}` }} role="img" aria-label={`Picture to share: ${text}`} />
      </div>
      <Button variant="primary" className="mt-3 w-full" disabled={!ready} onClick={picture}>
        <Share2 className="size-4" aria-hidden /> Share or save picture
      </Button>
      {format === 'overlay' && <p className="mt-2 text-xs text-silver-500">In CapCut: add your video, then Overlay → Add overlay, and pick this picture. The empty part stays see-through.</p>}

      <h3 className="mb-2 mt-6 text-[11px] font-semibold uppercase tracking-[0.22em] text-silver-400">As text</h3>
      <pre className="whitespace-pre-wrap rounded-xl bg-ink-800 p-3.5 font-sans text-sm text-silver-200">{text}</pre>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/10 bg-ink-900 text-[15px] font-semibold text-silver-100 active:bg-ink-800">
          <MessageCircle className="size-4" aria-hidden /> WhatsApp
        </a>
        <Button onClick={copy}><Copy className="size-4" aria-hidden /> Copy</Button>
      </div>
      {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
    </Sheet>
  )
}
