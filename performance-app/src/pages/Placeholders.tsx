import { LineChart, Users } from 'lucide-react'
import { useProfile, useRounds } from '../hooks/useData'
import { playerStats } from '../lib/stats'
import PhaseNotice from '../components/PhaseNotice'
import StatsGrid from '../components/StatsGrid'
import { PageHeader, SectionTitle, Spinner } from '../components/ui'

export function Performance() {
  const rounds = useRounds()
  const profile = useProfile()
  return (
    <>
      <PageHeader title="Performance" subtitle="Your numbers from completed rounds." />
      {rounds ? <StatsGrid stats={playerStats(rounds)} handicap={profile.handicap} /> : <Spinner />}
      <SectionTitle>More analytics</SectionTitle>
      <PhaseNotice phase={4} icon={LineChart} items={['Historical charts for score, fairways, GIR and putts', 'Driving distance from tracked tee shots', 'Trends over your last 5, 10 and 20 rounds', 'Filter by course and by 9 or 18 holes']} />
    </>
  )
}

export function Coaching() {
  return (
    <>
      <PageHeader title="Coaching" subtitle="For MIY Golf coaches and their students." />
      <PhaseNotice
        phase={5}
        icon={Users}
        items={['Coach dashboard', 'Student profiles (students choose to share with their coach)', "Track each student's rounds", 'Lesson history and coach comments', 'Student performance reports']}
      />
    </>
  )
}
