import { Link } from 'react-router-dom'
import { ChevronRight, Flag, Play } from 'lucide-react'
import { useRounds } from '../hooks/useData'
import RoundList from '../components/RoundList'
import { ButtonLink, EmptyState, PageHeader, SectionTitle, Spinner } from '../components/ui'

export default function Scorecard() {
  const rounds = useRounds()
  const inPlay = rounds?.find(r => r.status === 'in_progress')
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
      {!rounds ? <Spinner /> : rounds.length ? <RoundList rounds={rounds} /> : <EmptyState icon={<Flag className="size-5" />} title="No rounds yet" body="Rounds you play will be listed here." />}
    </>
  )
}
