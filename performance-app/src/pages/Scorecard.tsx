import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Flag, Play, Search } from 'lucide-react'
import { useRounds } from '../hooks/useData'
import RoundList, { shortDate } from '../components/RoundList'
import { Button, ButtonLink, EmptyState, PageHeader, SectionTitle, Spinner, inputCls, cx } from '../components/ui'

export default function Scorecard() {
  const rounds = useRounds()
  const inPlay = rounds?.find(r => r.status === 'in_progress')
  const [q, setQ] = useState('')
  const [many, setMany] = useState(false)
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = (rounds ?? []).filter(r => {
    const text = `${r.courseName} ${shortDate(r.playedAt)} ${(r.partners ?? []).map(p => p.name).join(' ')} ${r.notes ?? ''}`.toLowerCase()
    return words.every(w => text.includes(w))
  })
  const shown = many || words.length ? found : found.slice(0, 30)
  return (
    <>
      <PageHeader
        title="Scorecard"
        subtitle="Every round you play, hole by hole."
        action={
          <ButtonLink to="/round/new" variant="primary" className="h-10 px-3.5">
            <Flag className="size-4" aria-hidden /> New
          </ButtonLink>
        }
      />
      {inPlay && (
        <Link to={`/rounds/${inPlay.id}/play`} className="flex items-center gap-3 rounded-2xl border border-warn/30 bg-warn/10 p-4 active:bg-warn/15">
          <Play className="size-5 text-warn" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-white">Continue your round</span>
            <span className="block truncate text-xs text-silver-300">{inPlay.courseName}</span>
          </span>
          <ChevronRight className="size-4 text-silver-400" aria-hidden />
        </Link>
      )}
      <SectionTitle>All rounds</SectionTitle>
      {!rounds ? <Spinner /> : rounds.length ? (
        <>
          {rounds.length > 5 && (
            <label className="relative mb-3 block">
              <Search className="pointer-events-none absolute left-3.5 top-4 size-4 text-silver-500" aria-hidden />
              <input type="search" className={cx(inputCls, '!pl-10')} value={q} onChange={e => setQ(e.target.value)} placeholder="Course, month, player or note" aria-label="Search rounds" />
            </label>
          )}
          {shown.length ? <RoundList rounds={shown} /> : <EmptyState icon={<Search className="size-5" />} title="No rounds found" body="Try another course name, month or player." />}
          {found.length > shown.length && <Button className="mt-3 w-full" onClick={() => setMany(true)}>Show all {found.length} rounds</Button>}
        </>
      ) : <EmptyState icon={<Flag className="size-5" />} title="No rounds yet" body="Rounds you play will be listed here." />}
    </>
  )
}
