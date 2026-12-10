import { useLiveQuery } from 'dexie-react-hooks'
import { db, defaultProfile } from '../lib/db'

export const useProfile = () => useLiveQuery(() => db.profile.get('me'), []) ?? defaultProfile()

export const useRounds = () => useLiveQuery(() => db.rounds.orderBy('playedAt').reverse().toArray(), [])

export const usePendingCount = () => useLiveQuery(() => db.outbox.count(), []) ?? 0
