import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { clubName } from '../lib/clubs'
import { fmtSg, lieName } from '../lib/sg'
import type { LabShot } from '../lib/shotlab'
import { toHole } from '../lib/shotwords'
import type { Club, Units } from '../lib/types'
import { shortDate } from './RoundList'
import { cx } from './ui'

/** Single shots, each a link to its place in the replay. */
export default function ShotList({ shots, bag, units, course = true }: { shots: LabShot[]; bag: Club[]; units: Units; /** Name the round too. */ course?: boolean }) {
  return (
    <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
      {shots.map((s, i) => (
        <li key={i}>
          <Link to={`/rounds/${s.roundId}/shots?hole=${s.hole}&shot=${s.n}`} className="flex items-center gap-3 px-4 py-3 active:bg-white/[0.03]">
            <span className="min-w-0 flex-1">
              <span className="tabular block truncate text-sm font-semibold text-white">{s.lie === 'G' ? 'Putt' : (clubName(bag, s.club) ?? 'Shot')}<span className="font-medium text-silver-300"> · {toHole(s.dist, s.lie, units)}{s.left ? ` → ${toHole(s.left, s.endLie === 'hole' ? null : s.endLie, units)}` : s.endLie === 'hole' ? ' → in' : ''}{s.pen ? ` · +${s.pen}` : ''}</span></span>
              <span className="block truncate text-xs text-silver-400">Hole {s.hole}{s.lie === 'G' ? '' : `, ${lieName(s.lie).toLowerCase()}`}{course ? ` · ${shortDate(s.playedAt)} · ${s.courseName}` : ` · par ${s.par}`}</span>
            </span>
            {s.sg != null && <b className={cx('tabular shrink-0 text-sm', s.sg < 0 ? 'text-bad' : 'text-good')}>{fmtSg(s.sg, 2)}</b>}
            <ChevronRight className="size-4 shrink-0 text-silver-500" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  )
}
