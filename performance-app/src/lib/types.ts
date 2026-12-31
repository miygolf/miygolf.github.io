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

/** Where a shot was played from on the map: a GPS position, or a spot the player tapped. */
export interface ShotPos extends LatLng {
  /** Accuracy in metres. */
  acc: number
  by: 'gps' | 'map'
}

/** How the ball was hit, when the player notes it. */
export type Strike = 'pure' | 'thin' | 'fat' | 'left' | 'right'

/** One stroke: the ball's place before it was hit. Where it finished is the next stroke's place. */
export interface TrackedShot {
  lie: Lie
  /** Distance to the hole in metres. Null while nobody has said: it is asked, never made up. */
  dist: number | null
  /** Penalty strokes taken after this shot (e.g. 1 for water). */
  pen?: number
  club?: string | null
  pos?: ShotPos
  /** `dist` was measured from `pos`, so it follows when the ball or the flag is moved. */
  auto?: boolean
  /** The lie is the app's assumption: the course map could not tell. */
  guess?: boolean
  /** Laid out from a score: its club has not been asked yet. */
  todo?: boolean
  /** The player kept a typed distance although the shot's place measures another one. */
  kept?: boolean
  strike?: Strike
  at?: string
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
  /** GPS marks saved before version 1.2. Read together with `track` (see shotsOf), and moved into it on the first change. */
  shots?: Shot[]
  /** Shot by shot. Counts for strokes gained once its strokes match the hole's score. */
  track?: TrackedShot[]
  /** The score was filled in from the shots, so it follows when a shot is changed. */
  holed?: boolean
  /** Where the flag was that day. Without it, distances are to the middle of the green. */
  pin?: LatLng
  /** Stroke index (1 = hardest), copied from the course when the round starts. */
  si?: number
  /** Penalty strokes taken on this hole (already included in `strokes`). */
  pen?: number
  /** Picked up or conceded: the hole is done, but has no score. */
  picked?: boolean
  /** The par is a stock one, because the course map has none and the player has not checked it yet. */
  guess?: boolean
  /** When this hole was last changed. Decides which device counts when both changed it. */
  at?: string
}

/** Two devices entered something different on the same hole. The round shows one, this is the other, until the player chooses. */
export interface Clash {
  /** Position in the round's holes. */
  hole: number
  /** A partner's id. Without it, the player's own hole. */
  who?: string
  card: Partial<HoleScore>
}

/** How often each device has sent this record, so a device knows its own earlier version when it sees it. */
export type Rev = Record<string, number>

/** Green location. Only ever from real data: OpenStreetMap or the player's own GPS / map taps. */
export interface GreenGeo {
  polygon?: LatLng[]
  front?: LatLng
  middle?: LatLng
  back?: LatLng
}

export type FeatureKind = 'bunker' | 'water' | 'fairway' | 'tee'

/** A bunker, water, fairway or tee outline from OpenStreetMap, or drawn by the player. */
export interface HoleFeature {
  kind: FeatureKind
  poly: LatLng[]
  /** Drawn by the player. */
  own?: boolean
}

export interface CourseHole {
  ref: number
  par: number
  handicap?: number
  /** Tee-to-green line from OpenStreetMap, or drawn by the player. */
  line?: LatLng[]
  green?: GreenGeo
  /** Bunkers, water, fairways and tees near this hole. */
  features?: HoleFeature[]
  /** What the player drew here. A map update leaves it alone. */
  own?: { line?: boolean; green?: boolean }
}

/** A set of tees with the numbers printed on the course's scorecard (18-hole rating). */
export interface CourseTee {
  id: string
  name: string
  rating: number
  slope: number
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
  /** Tees the player added from the scorecard, for the handicap index. */
  tees?: CourseTee[]
  /** 2 = downloaded with bunkers, water, fairways and tees. */
  detail?: number
  /** Greens, bunkers and water on a map that has no holes: they join a hole once the player draws it. */
  spare?: { greens: LatLng[][]; features: HoleFeature[] }
  /** Maps a coach shared, by their id in the cloud: what the coach had last time, as short marks per hole. */
  coach?: Record<string, { at: string; by: string; seen: Record<string, { par: string; handicap: string; line: string; green: string; features: string[] }> }>
  rev?: Rev
  deleted?: boolean
  updatedAt: string
}

export type GameId = 'stroke' | 'stableford' | 'match' | 'skins'

/** Someone playing in the same flight. Kept inside the round; they need no account. */
export interface Partner {
  id: string
  name: string
  /** Course handicap: strokes they get on this course. */
  hcp: number | null
  /** One entry per hole of the round. */
  strokes: (number | null)[]
  /** Positions in `strokes` where they picked up. */
  picked?: number[]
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
  /** Tee played, with its 18-hole rating and slope. */
  tee?: { name: string; rating: number; slope: number }
  /** The player's own course handicap for this round (strokes received). */
  playing?: number | null
  game?: GameId
  partners?: Partner[]
  notes?: string
  /** Holes that two devices filled in differently. */
  clash?: Clash[]
  rev?: Rev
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

/** The version of a record this device last had in common with the cloud. */
export interface BaseItem {
  table: OutboxItem['table']
  key: string
  /** The cloud's own mark of that version. Null while the record was never seen there. */
  v: string | null
  data: unknown
  /** On its way to the cloud. Still here when the answer never came back, for example with a weak signal. */
  sent?: unknown
}
