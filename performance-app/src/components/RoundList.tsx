import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { Round } from '../lib/types'
import { fmt, roundTotals } from '../lib/stats'
import { Badge } from './ui'

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export default function RoundList({ rounds }: { rounds: Round[] }) {
  return (
    <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
      {rounds.map(r => {
        const t = roundTotals(r)
        return (
          <li key={r.id}>
            <Link to={r.status === 'in_progress' ? `/rounds/${r.id}/play` : `/rounds/${r.id}`} className="flex items-center gap-4 px-4 py-3.5 active:bg-white/[0.03]">
              <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-ink-800 text-center">
                <span className="tabular text-lg font-bold leading-none text-white">{t.holesPlayed ? t.strokes : '–'}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold text-white">{r.courseName}</span>
                  {r.sample && <Badge>Sample</Badge>}
                  {r.status === 'in_progress' && <Badge tone="warn">In play</Badge>}
                </div>
                <div className="mt-0.5 text-xs text-silver-400">
                  {shortDate(r.playedAt)} · {r.holesCount} holes
                  {t.putts != null && ` · ${t.putts} putts${t.puttHoles < t.holesPlayed ? ` on ${t.puttHoles}` : ''}`}
                  {r.status === 'complete' && t.holesPlayed > 0 && t.holesPlayed < r.holesCount && <span className="text-warn"> · {t.holesPlayed + t.picked < r.holesCount ? `${r.holesCount - t.holesPlayed - t.picked} without score` : `${t.picked} picked up`}</span>}
                </div>
              </div>
              {t.holesPlayed > 0 && (
                <span className={`tabular text-sm font-semibold ${t.toPar <= 0 ? 'text-good' : 'text-silver-200'}`}>{fmt.toPar(t.toPar)}</span>
              )}
              <ChevronRight className="size-4 text-silver-500" aria-hidden />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
