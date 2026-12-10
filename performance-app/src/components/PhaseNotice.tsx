import type { LucideIcon } from 'lucide-react'
import { Card } from './ui'

/** Used by screens whose features arrive in a later build phase. */
export default function PhaseNotice({ phase, icon: Icon, items }: { phase: number; icon: LucideIcon; items: string[] }) {
  return (
    <Card className="relative overflow-hidden">
      <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-white/[0.04] blur-2xl" />
      <div className="flex items-center gap-3">
        <div className="grid size-11 place-items-center rounded-xl bg-white/[0.06] text-silver-200">
          <Icon className="size-5" aria-hidden />
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-silver-400">Coming in Phase {phase}</div>
          <div className="font-semibold text-white">Being built next</div>
        </div>
      </div>
      <ul className="mt-4 space-y-2">
        {items.map(i => (
          <li key={i} className="flex gap-2.5 text-sm text-silver-300">
            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-silver-500" aria-hidden />
            {i}
          </li>
        ))}
      </ul>
    </Card>
  )
}
