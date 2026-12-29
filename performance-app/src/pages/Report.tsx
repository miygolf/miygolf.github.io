import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { useProfile, useRounds } from '../hooks/useData'
import type { RangeKey } from '../lib/analytics'
import { usePro } from '../lib/pro'
import { ProWall } from '../components/Pro'
import ReportView from '../components/ReportView'
import { Spinner } from '../components/ui'

/** The player's own performance report, from the rounds on this phone. */
export default function Report() {
  const rounds = useRounds()
  const p = useProfile()
  const pro = usePro()
  const [range, setRange] = useState<RangeKey>('10')
  if (!rounds) return <Spinner />
  return (
    <>
      <Link to="/performance" className="no-print -ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
        <ChevronLeft className="size-4" aria-hidden /> Performance
      </Link>
      {!pro.open && rounds.some(r => !r.sample) ? <ProWall tool="trends" /> : <ReportView name={p.fullName || 'My report'} handicap={p.handicap} homeClub={p.homeClub} rounds={rounds} units={p.units} range={range} onRange={setRange} />}
    </>
  )
}
