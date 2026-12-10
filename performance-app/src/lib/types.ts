export type Units = 'yards' | 'metres'
export type Role = 'player' | 'coach'

export interface Profile {
  id: 'me'
  fullName: string
  handicap: number | null
  homeClub: string
  units: Units
  role: Role
  updatedAt: string
}

export type FairwayResult = 'hit' | 'left' | 'right' | 'short' | 'na'

export interface HoleScore {
  number: number
  par: number
  strokes: number | null
  putts: number | null
  fairway: FairwayResult | null
  /** Greens in regulation. Worked out from strokes, putts and par when null. */
  gir: boolean | null
}

export interface Round {
  id: string
  courseName: string
  /** Set once a course from the course list is used (Phase 2). */
  courseId: string | null
  holesCount: 9 | 18
  playedAt: string
  status: 'in_progress' | 'complete'
  holes: HoleScore[]
  /** True for rounds added by "Load sample rounds" — never synced. */
  sample?: boolean
  updatedAt: string
}

export interface OutboxItem {
  id?: number
  table: 'profiles' | 'rounds'
  op: 'upsert' | 'delete'
  key: string
  createdAt: string
  attempts: number
  lastError?: string
}

export interface Meta {
  key: string
  value: unknown
}
