export type Units = 'yards' | 'metres'
export type Role = 'player' | 'coach'

export type ClubType = 'driver' | 'wood' | 'hybrid' | 'iron' | 'wedge' | 'putter'

export interface Club {
  id: string
  name: string
  type: ClubType
  inBag: boolean
  /** The player's own carry distance, stored in metres. */
  distance: number | null
}

export interface Profile {
  id: 'me'
  fullName: string
  handicap: number | null
  homeClub: string
  units: Units
  role: Role
  /** Clubs (Phase 3). Missing until the player first opens My Bag. */
  bag?: Club[]
  updatedAt: string
}

export type FairwayResult = 'hit' | 'left' | 'right' | 'short' | 'na'

export interface LatLng {
  lat: number
  lng: number
}

/** A GPS position the player marked during a round. */
export interface Shot {
  id: string
  lat: number
  lng: number
  /** GPS accuracy in metres when it was marked. */
  accuracy: number
  at: string
  /** Club used (Phase 3). */
  club: string | null
}

/** Where a shot was played from: Tee, Fairway, Rough, Sand, Trees / trouble, Green. */
export type Lie = 'T' | 'F' | 'R' | 'S' | 'X' | 'G'

/** One stroke entered shot by shot, for strokes gained. */
export interface TrackedShot {
  lie: Lie
  /** Distance to the hole in metres, as entered (or taken from a real GPS mark / course map). */
  dist: number
  /** Penalty strokes taken after this shot (e.g. 1 for water). */
  pen?: number
}

export interface HoleScore {
  number: number
  par: number
  strokes: number | null
  putts: number | null
  fairway: FairwayResult | null
  /** Greens in regulation. Worked out from strokes, putts and par when null. */
  gir: boolean | null
  /** Which course hole this is, for GPS: loop name + hole number on that loop. */
  loop?: string
  ref?: number
  shots?: Shot[]
  /** Shot by shot, for strokes gained. Counts once its strokes match the hole's score. */
  track?: TrackedShot[]
}

/** Green location. Only ever from real data: OpenStreetMap or the player's own GPS / map taps. */
export interface GreenGeo {
  polygon?: LatLng[]
  front?: LatLng
  middle?: LatLng
  back?: LatLng
}

export interface CourseHole {
  ref: number
  par: number
  handicap?: number
  /** Tee-to-green line from OpenStreetMap. */
  line?: LatLng[]
  green?: GreenGeo
}

/** A set of holes played in order — "Main" for most courses, or e.g. "Hills" / "Lakes" for 27-hole clubs. */
export interface CourseLoop {
  name: string
  holes: CourseHole[]
}

export interface Course {
  id: string
  name: string
  source: 'osm' | 'custom' | 'sample'
  osm?: { type: 'way' | 'relation'; id: number }
  center?: LatLng
  loops: CourseLoop[]
  deleted?: boolean
  updatedAt: string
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
  deleted?: boolean
  updatedAt: string
}

export interface OutboxItem {
  id?: number
  table: 'profiles' | 'rounds' | 'courses'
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
