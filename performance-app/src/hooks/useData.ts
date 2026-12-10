import { useLiveQuery } from 'dexie-react-hooks'
import { db, defaultProfile } from '../lib/db'

export const useProfile = () => useLiveQuery(() => db.profile.get('me'), []) ?? defaultProfile()

export const useRounds = () => useLiveQuery(async () => (await db.rounds.orderBy('playedAt').reverse().toArray()).filter(r => !r.deleted), [])

export const useCourses = () => useLiveQuery(async () => (await db.courses.orderBy('name').toArray()).filter(c => !c.deleted), [])

export const usePendingCount = () => useLiveQuery(() => db.outbox.count(), []) ?? 0
