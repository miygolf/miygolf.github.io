import { ArrowUpRight, Info, Target } from 'lucide-react'
import type { Insight } from '../lib/insights'
import { cx } from './ui'

const ICON = { good: ArrowUpRight, work: Target, info: Info }
const WORD = { good: 'Good', work: 'To work on', info: 'Note' }

/** What stood out, best news first. The icon has a word for screen readers, so colour is never the only sign. */
export default function InsightList({ items, className }: { items: Insight[]; className?: string }) {
  return (
    <ul className={cx('space-y-3.5', className)}>
      {items.map(i => {
        const Icon = ICON[i.tone]
        return (
          <li key={i.id} className="flex gap-3">
            <span className={cx('grid size-8 shrink-0 place-items-center rounded-lg', i.tone === 'good' ? 'bg-good/15 text-good' : i.tone === 'work' ? 'bg-warn/15 text-warn' : 'bg-white/[0.07] text-silver-300')}>
              <Icon className="size-4" aria-hidden />
              <span className="sr-only">{WORD[i.tone]}</span>
            </span>
            <span className="min-w-0">
              <span className="block font-semibold leading-snug text-white">{i.title}</span>
              <span className="block text-sm text-silver-400">{i.body}</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
