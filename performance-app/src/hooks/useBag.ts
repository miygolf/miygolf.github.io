import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { bagOf, clubStats, measuredShots, sortClubs } from '../lib/clubs'
import { useProfile } from './useData'

export function useBag() {
  const p = useProfile()
  return sortClubs(bagOf(p.bag))
}

/** Measured shots and per-club stats from every round on this device. */
export function useClubData() {
  return useLiveQuery(async () => {
    const rounds = (await db.rounds.toArray()).filter(r => !r.deleted)
    const shots = measuredShots(rounds)
    return { shots, stats: clubStats(shots), rounds }
  }, [])
}
