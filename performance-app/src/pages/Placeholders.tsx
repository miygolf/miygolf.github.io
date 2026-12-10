import { Briefcase, Crosshair, Flag, LineChart, MapPin, Users } from 'lucide-react'
import { useProfile, useRounds } from '../hooks/useData'
import { playerStats } from '../lib/stats'
import PhaseNotice from '../components/PhaseNotice'
import StatsGrid from '../components/StatsGrid'
import { PageHeader, SectionTitle, Spinner } from '../components/ui'

export function Gps() {
  return (
    <>
      <PageHeader title="GPS" subtitle="Distances to the front, middle and back of the green." />
      <PhaseNotice
        phase={2}
        icon={MapPin}
        items={[
          'Your live position from the phone GPS (with a clear permission prompt)',
          'Front, middle and back green distances in yards or metres',
          'Hole number and par, with an interactive course map',
          'Choose the course and hole yourself',
          'Mark where each shot finished',
        ]}
      />
      <p className="mt-4 text-xs text-silver-500">Distances will only be shown from real GPS readings and real course data — never estimated or made up.</p>
    </>
  )
}

export function RoundNew() {
  return (
    <>
      <PageHeader title="New round" subtitle="Pick a course, tees and 9 or 18 holes." />
      <PhaseNotice phase={2} icon={Flag} items={['Course and hole selection', '9-hole or 18-hole round', 'Hole-by-hole scorecard that works offline', 'GPS distances while you play']} />
    </>
  )
}

export function Shots() {
  return (
    <>
      <PageHeader title="Shot Tracker" subtitle="See how far every club really goes." />
      <PhaseNotice phase={3} icon={Crosshair} items={['Mark each shot location with GPS', 'Pick the club you used', 'Distance between shots worked out for you', 'Shot history for each round', 'Club performance statistics']} />
    </>
  )
}

export function Bag() {
  return (
    <>
      <PageHeader title="My Bag" subtitle="Your clubs and how far you hit them." />
      <PhaseNotice phase={3} icon={Briefcase} items={['Driver, woods, hybrids, irons, wedges and putter', 'Choose which clubs are in your bag', 'Record your own distance for each club', 'Distances update from the Shot Tracker']} />
    </>
  )
}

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
