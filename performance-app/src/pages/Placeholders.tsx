import { Users } from 'lucide-react'
import PhaseNotice from '../components/PhaseNotice'
import { PageHeader } from '../components/ui'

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
