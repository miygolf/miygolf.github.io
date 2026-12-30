import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { drawReceipt, receiptNo, receiptPdf, receiptText, receiptWords, type Receipt } from '../lib/receipt'
import { saveFile } from '../lib/backup'
import Sheet from './Sheet'
import { Button, Notice } from './ui'

/** The receipt of a payment, as it looks on paper, with a PDF to keep. */
export default function ReceiptSheet({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  useEffect(() => {
    let on = true
    void drawReceipt(canvas.current!, receipt).then(() => on && setReady(true))
    return () => {
      on = false
    }
  }, [receipt])
  const no = receiptNo(receipt.no)
  const save = async () => {
    try {
      const how = await saveFile(receiptPdf(canvas.current!, `NGShot receipt ${no}`), `NGShot-receipt-${no}.pdf`)
      if (how === 'saved') setMsg({ tone: 'success', text: 'Saved to your downloads.' })
    } catch {
      setMsg({ tone: 'error', text: 'The PDF could not be made on this phone.' })
    }
  }
  return (
    <Sheet title={`${receiptWords(receipt).title} ${no}`} onClose={onClose}>
      <canvas ref={canvas} className="w-full rounded-xl border border-white/10" style={{ aspectRatio: '1240/1754', background: '#fff' }} role="img" aria-label={receiptText(receipt)} />
      <Button variant="primary" className="mt-3 w-full" disabled={!ready} onClick={save}><Download className="size-4" aria-hidden /> Save as PDF</Button>
      {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
    </Sheet>
  )
}
