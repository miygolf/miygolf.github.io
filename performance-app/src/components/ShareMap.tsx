import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Users } from 'lucide-react'
import { useOnline } from '../hooks/useOnline'
import { useProfile } from '../hooks/useData'
import { drawnHoles } from '../lib/osm'
import { usePro } from '../lib/pro'
import { shareCourse, sharing as sharingOf, stopSharing } from '../lib/sharemap'
import type { Course } from '../lib/types'
import { Button, Card, Notice } from './ui'

/** For a coach: draw a course once, and every approved student has it. */
export default function ShareMap({ course }: { course: Course }) {
  const pro = usePro()
  const profile = useProfile()
  const online = useOnline()
  const sharing = useLiveQuery(() => sharingOf(course.id), [course.id])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!pro.uid || !pro.canCoach || profile?.role !== 'coach' || !sharing || course.source === 'sample' || (!sharing.on && !drawnHoles(course))) return null

  const run = async (fn: (id: string) => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn(course.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const n = sharing.students
  return (
    <Card>
      <p className="font-semibold text-white">{sharing.on ? 'Shared with your students' : 'Share this map with your students'}</p>
      <p className="mt-0.5 text-sm text-silver-400" role={sharing.on ? 'status' : undefined}>
        {sharing.on
          ? `${n ? `${n} approved student${n === 1 ? '' : 's'} can get` : 'Every student you approve gets'} this map when their app syncs. Changes you make follow by themselves.`
          : 'Every student you approved gets the holes, pars, greens, bunkers and water. Your rounds and scores are not shared.'}
      </p>
      <Button className="mt-3 w-full" disabled={busy || !online} onClick={() => void run(sharing.on ? stopSharing : shareCourse)}>
        <Users className="size-4" aria-hidden /> {!online ? 'Needs internet' : sharing.on ? (busy ? 'Stopping…' : 'Stop sharing') : busy ? 'Sharing…' : 'Share with my students'}
      </Button>
      {sharing.on && <p className="mt-2 text-xs text-silver-400">When you stop, students keep the map they have.</p>}
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
    </Card>
  )
}
