import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { fmtSg } from '../lib/sg'
import { cx } from './ui'

export interface BandRow {
  id: string
  label: string
  count: number
  sg: number | null
  facts: string
  /** Opened by a tap. */
  more?: ReactNode
}

/** Fewer shots than this get no bar: one lucky shot is not a pattern. */
const FEW = 3

/**
 * One line per kind of shot: strokes gained per shot as a bar either side of zero, the same scale down
 * the list. The signed number and the facts underneath say it without the colour.
 */
export default function BandList({ rows, label }: { rows: BandRow[]; label: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const max = Math.max(0.2, ...rows.filter(r => r.count >= FEW).map(r => Math.abs(r.sg ?? 0)))
  return (
    <ul className="divide-y divide-white/[0.06]" aria-label={label}>
      {rows.map(r => {
        const few = r.count < FEW
        const v = r.sg
        const w = v == null || few ? 0 : (Math.abs(v) / max) * 50
        const on = open === r.id
        const body = (
          <>
            <span className="grid grid-cols-[1fr_6.5rem_3.25rem] items-center gap-3">
              <span className="truncate text-sm font-semibold text-white">{r.label}</span>
              <span className="relative h-2.5 rounded bg-white/[0.04]" aria-hidden>
                <span className="absolute inset-y-[-3px] left-1/2 w-px bg-white/25" />
                {w > 0.5 && <span className={cx('absolute inset-y-0 block', v! > 0 ? 'left-1/2 rounded-r bg-good' : 'right-1/2 rounded-l bg-bad')} style={{ width: `${w}%` }} />}
              </span>
              <span className={cx('tabular text-right text-sm font-bold', v == null || few ? 'text-silver-500' : 'text-white')}>{v == null ? '—' : fmtSg(v, 2)}</span>
            </span>
            <span className="mt-0.5 flex items-center justify-between gap-2 text-xs text-silver-400">
              <span>{r.facts}{few && r.count ? ' Too few to judge.' : ''}</span>
              {r.more && <ChevronDown className={cx('size-4 shrink-0 text-silver-500 transition-transform', on && 'rotate-180')} aria-hidden />}
            </span>
          </>
        )
        return (
          <li key={r.id} className="py-3 first:pt-0 last:pb-0">
            {r.more ? (
              <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.id)} className="block w-full text-left">{body}</button>
            ) : (
              <div>{body}</div>
            )}
            {on && <div className="mt-3">{r.more}</div>}
          </li>
        )
      })}
    </ul>
  )
}

export const BandKey = () => (
  <p className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-silver-500">Number = strokes gained per shot, on average. Bar to the right = better than the golfer you compare with, to the left = worse.</p>
)
