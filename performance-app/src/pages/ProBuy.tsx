import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, Download, MessageCircle } from 'lucide-react'
import { PRICE, REFUND } from '../lib/pro'
import { SELLER } from '../lib/receipt'
import { download, saveFile } from '../lib/backup'
import { CodeCard } from '../components/ProCode'
import { Button, Card, Notice, PageHeader, SectionTitle } from '../components/ui'

const QR = import.meta.env.BASE_URL + 'pay/duitnow-qr.png'
const WHATSAPP = `https://wa.me/60198728829?text=${encodeURIComponent(`Hi, I have paid RM ${PRICE} for NGShot Pro (one year). I am sending the payment slip here.\n\nName for the receipt: `)}`

/** How to pay: the owner's own DuitNow QR, unchanged. It holds no amount, so the buyer types it. The owner checks the payment and sends a code. */
export default function ProBuy() {
  // Fetched at once, so that the share sheet opens straight from the tap (iPhone asks for that).
  const [picture, setPicture] = useState<Blob | null>(null)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const get = () => fetch(QR).then(r => (r.ok ? r.blob() : Promise.reject(new Error())))
  useEffect(() => void get().then(setPicture, () => {}), [])
  const save = async () => {
    const name = 'NGShot-Pro-DuitNow-QR.png'
    try {
      const b = picture ?? (await get())
      if (/Android/.test(navigator.userAgent)) download(b, name)
      else if ((await saveFile(b, name)) !== 'saved') return
      setMsg({ tone: 'success', text: 'The QR is in your downloads.' })
    } catch {
      setMsg({ tone: 'error', text: 'The QR could not be saved. Are you online?' })
    }
  }
  return (
    <>
      <PageHeader title="Buy NGShot Pro" subtitle={`RM ${PRICE} for one year.`} back={<Link to="/pro" className="-ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400"><ChevronLeft className="size-4" aria-hidden /> NGShot Pro</Link>} />
      <SectionTitle>1. Pay RM {PRICE}</SectionTitle>
      <Card>
        <img src={QR} alt={`DuitNow QR of ${SELLER[0]}`} width={467} height={660} className="mx-auto h-auto w-full max-w-[264px] rounded-xl" style={{ background: '#fff' }} />
        <p className="mt-3 text-sm text-silver-200">Scan it with your bank or e-wallet app and type <b className="font-semibold text-white">RM {PRICE}</b> as the amount. Check that the name is {SELLER[0]} before you pay. {REFUND}</p>
        <p className="mt-2 text-sm text-silver-400">On this phone? Save the QR, open your bank or e-wallet app, tap Scan, then choose the picture from your photos.</p>
        <Button className="mt-3 w-full" onClick={save}><Download className="size-4" aria-hidden /> Save the QR</Button>
        {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      </Card>
      <SectionTitle>2. Send the payment slip</SectionTitle>
      <Card>
        <p className="text-sm text-silver-300">Add your name. It is printed on your receipt.</p>
        <a href={WHATSAPP} target="_blank" rel="noopener" className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-[15px] font-semibold text-ink-950 active:bg-silver-200">
          <MessageCircle className="size-4" aria-hidden /> Send on WhatsApp
        </a>
      </Card>
      <SectionTitle>3. Type your code</SectionTitle>
      <p className="mb-3 text-sm text-silver-400">We check the payment by hand and send you a code. Your receipt opens as soon as you use it.</p>
      <CodeCard />
    </>
  )
}
