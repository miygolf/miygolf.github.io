import { Target } from 'lucide-react'
import { fmtSg } from '../lib/sg'
import type { Focus } from '../lib/shotlab'
import { Card } from './ui'

/** One place where strokes go, what the shots show, and what to do about it. */
export default function FocusCard({ f, place }: { f: Focus; place: number }) {
  return (
    <Card as="li">
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-700 text-sm font-bold text-white">{place}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-semibold text-white">{f.title}</h3>
            <span className="shrink-0 text-right"><b className="tabular text-lg text-bad">{fmtSg(f.per18)}</b></span>
          </div>
          <p className="text-sm text-silver-300">{f.facts}</p>
          <p className="mt-0.5 text-xs text-silver-500">{Math.abs(f.per18).toFixed(1)} strokes lost per 18 holes · from {f.count} shots</p>
          <p className="mt-2.5 flex gap-2 rounded-xl bg-ink-800 px-3 py-2.5 text-sm text-silver-200"><Target className="mt-0.5 size-4 shrink-0 text-silver-400" aria-hidden /> {f.idea}</p>
        </div>
      </div>
    </Card>
  )
}
