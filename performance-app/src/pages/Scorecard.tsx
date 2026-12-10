import { ClipboardList, Flag } from 'lucide-react'
import { useRounds } from '../hooks/useData'
import RoundList from '../components/RoundList'
import PhaseNotice from '../components/PhaseNotice'
import { ButtonLink, EmptyState, PageHeader, SectionTitle, Spinner } from '../components/ui'

export default function Scorecard() {
  const rounds = useRounds()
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
      <PhaseNotice
        phase={2}
        icon={ClipboardList}
        items={[
          '9-hole and 18-hole scorecards',
          'Score, putts, fairway hit and green in regulation for each hole',
          'Totals and score to par worked out for you',
          'Works offline on the course and syncs when you are back online',
        ]}
      />
      <SectionTitle>All rounds</SectionTitle>
      {!rounds ? <Spinner /> : rounds.length ? <RoundList rounds={rounds} /> : <EmptyState icon={<Flag className="size-5" />} title="No rounds yet" body="Rounds you play will be listed here." />}
    </>
  )
}
