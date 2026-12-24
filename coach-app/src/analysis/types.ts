export type Pt = [number, number, number]            // picture: x, y in image heights, visibility 0–1
export type P3 = [number, number, number]            // 3D estimate in metres
export interface Pose { p: Pt[]; w?: P3[] }
export interface Frame extends Pose { t: number; b?: Blob }

export type View = 'face' | 'line'
export type Club = 'driver' | 'wood' | 'hybrid' | 'iron' | 'wedge' | 'putter'
export type Level = 'beginner' | 'intermediate' | 'advanced' | 'pro'
export type Miss = 'fat' | 'thin' | 'slice' | 'hook' | 'push' | 'pull' | 'short'
export type PhaseKey = 'setup' | 'backswing' | 'transition' | 'downswing' | 'impact' | 'follow' | 'balance'
export type PosKey = 'address' | 'takeaway' | 'backswing' | 'top' | 'transition' | 'downswing' | 'impact' | 'follow' | 'finish'
export type Positions = Record<PosKey, number>       // frame numbers
export type Anchors = Pick<Positions, 'address' | 'top' | 'impact' | 'finish'>

export interface Player { level: Level; mobility: 'normal' | 'limited'; miss: Miss | null }
export interface Raw { value: number; sure: number }  // sure: 0–1, how clearly the body points were seen
export interface Measured extends Raw {
  key: string; confidence: number; score: number; side: 'low' | 'high' | null
  range: [number, number, number, number]
}
export interface PhaseScore { key: PhaseKey; score: number | null; confidence: number; from: string[] }
export interface Fault {
  id: string; sev: number; confidence: number; at: PosKey; seen: { key: string; value: number }[]; fitsMiss: boolean
}
export interface Report {
  v: number; view: View; club: Club; player: Player
  measures: Measured[]; unread: string[]; phases: PhaseScore[]
  score: number | null; confidence: number; faults: Fault[]; strengths: string[]
  rough: Record<string, number>
  quality: { fps: number; heard: boolean; notes: string[] }
}
export interface Swing {
  id: string; at: number; view: View; club: Club; ar: number
  anchors: Anchors; pos: Positions; frames: Frame[]; heard: boolean
  report: Report; demo?: boolean
  drawings?: Drawing[]
}
export interface Drawing { frame: number; kind: 'line' | 'circle' | 'free'; pts: [number, number][] }
