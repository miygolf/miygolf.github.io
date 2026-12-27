import { X } from 'lucide-react'
import { Button } from './ui'

/** The phone is on another hole than the screen. Offers to switch, never switches by itself. */
export default function HoleHint({ hole, loop, onGo, onStay, className = '' }: { hole: number | undefined; loop?: string; onGo: () => void; onStay: () => void; className?: string }) {
  return (
    <div className={`flex items-center gap-2 rounded-xl border border-warn/30 bg-ink-900 py-2 pl-3.5 pr-2 text-sm ${className}`} role="status">
      <span className="flex-1 text-silver-200">You look to be on <b className="text-white">{loop ? `${loop}, ` : ''}hole {hole}</b>.</span>
      <Button variant="primary" className="!h-10 !px-3 text-sm" onClick={onGo}>Go there</Button>
      <button type="button" aria-label="Stay on this hole" className="grid size-10 place-items-center text-silver-400" onClick={onStay}><X className="size-4" /></button>
    </div>
  )
}
