import { analyse } from './analytics'
import { today, type Assessment, type CoachingFile, type CoachNote, type CoachPackage, type Drill, type DrillCategory, type DrillDraft, type PracticeLog } from './coach'
import type { Round } from './types'

/* The coaching programme: lessons → practice → review → performance. */

export const SKILLS = [
  { id: 'driving', name: 'Driving' },
  { id: 'irons', name: 'Iron play' },
  { id: 'short_game', name: 'Short game' },
  { id: 'bunker', name: 'Bunker' },
  { id: 'putting', name: 'Putting' },
  { id: 'course', name: 'Course management' },
  { id: 'mental', name: 'Mental game' },
  { id: 'fitness', name: 'Fitness' },
] as const

export const SKILL_TAGS = ['Set-up', 'Grip', 'Driving', 'Irons', 'Wedges', 'Chipping', 'Pitching', 'Bunker', 'Putting', 'Distance control', 'Course management', 'Mental game', 'Fitness']

export const DRILL_CATS: { id: DrillCategory; name: string }[] = [
  { id: 'putting', name: 'Putting' },
  { id: 'short_game', name: 'Short game' },
  { id: 'full_swing', name: 'Full swing' },
  { id: 'on_course', name: 'On course' },
  { id: 'fitness', name: 'Fitness' },
  { id: 'other', name: 'Other' },
]
export const catName = (c: DrillCategory) => DRILL_CATS.find(x => x.id === c)?.name ?? 'Other'

type Preset = Pick<DrillDraft, 'title' | 'category' | 'instructions' | 'checklist' | 'attempts' | 'goal' | 'perWeek'>
/** Starting points the coach can change. */
export const DRILL_PRESETS: Preset[] = [
  { title: 'Gate drill (6 ft)', category: 'putting', instructions: 'Two tees just wider than the ball, 10 cm in front of it, 6 ft from the hole. Count putts that pass through the gate and drop.', checklist: ['Set the gate', 'Same routine every putt'], attempts: 20, goal: 16, perWeek: 4 },
  { title: 'Clock drill (3 ft)', category: 'putting', instructions: '12 balls in a circle 3 ft around the hole. Hole all 12 in a row; start again after a miss. Count how many you hole.', checklist: [], attempts: 12, goal: 12, perWeek: 3 },
  { title: 'Lag putting (30–40 ft)', category: 'putting', instructions: 'Putt to a hole 30–40 ft away. Count putts that finish within 3 ft (one club length).', checklist: [], attempts: 10, goal: 7, perWeek: 2 },
  { title: 'Chip to a 3 ft circle', category: 'short_game', instructions: 'Chip from the fringe to a hole 10–20 yd away. Count chips that finish inside 3 ft.', checklist: ['Pick a landing spot', 'Weight on the front foot'], attempts: 20, goal: 12, perWeek: 3 },
  { title: 'Up-and-down challenge', category: 'short_game', instructions: 'Drop a ball in 10 different spots around the green. Chip or pitch and putt out. Count up-and-downs.', checklist: [], attempts: 10, goal: 5, perWeek: 2 },
  { title: 'Bunker: out first time', category: 'short_game', instructions: 'Open the face, splash the sand 2 inches behind the ball. Count balls that land on the green.', checklist: [], attempts: 10, goal: 8, perWeek: 1 },
  { title: 'Wedge ladder 50–60–70 yd', category: 'full_swing', instructions: 'Hit 5 balls to each of 50, 60 and 70 yd, then back down. Count balls that land within 5 yd of the target.', checklist: ['Warm up 10 balls', 'Same tempo for every length'], attempts: 30, goal: 20, perWeek: 3 },
  { title: 'Fairway finder', category: 'full_swing', instructions: 'Pick two targets 30 yd apart as a fairway. Hit 14 drives with your full routine. Count drives that finish between them.', checklist: ['Full pre-shot routine', 'Change target every ball'], attempts: 14, goal: 9, perWeek: 2 },
  { title: 'Alignment-stick swings', category: 'full_swing', instructions: 'Lay a stick along your feet line and one on the ball-target line. Make slow half swings, then full swings.', checklist: ['Sticks down', '20 half swings', '20 full swings'], attempts: null, goal: null, perWeek: 3 },
  { title: '9 holes, two balls', category: 'on_course', instructions: 'Play two balls on every hole and score the worse one. Note where the shots were lost.', checklist: [], attempts: null, goal: null, perWeek: 1 },
  { title: 'Mobility and core (15 min)', category: 'fitness', instructions: 'Hip rotations, thoracic turns, plank 3 × 30 s, glute bridges 3 × 12.', checklist: ['Hips', 'Upper back', 'Plank', 'Bridges'], attempts: null, goal: null, perWeek: 5 },
]

export const PACKAGE_PRESETS = [
  { name: '5-session programme', sessions: 5, months: 3 },
  { name: '10-session programme', sessions: 10, months: 6 },
]

/* ------------------------------ dates ------------------------------ */

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const parse = (s: string) => new Date(s.slice(0, 10) + 'T12:00:00')
export const addDays = (s: string, n: number) => {
  const d = parse(s)
  d.setDate(d.getDate() + n)
  return iso(d)
}
export const addMonths = (s: string, n: number) => {
  const d = parse(s)
  d.setMonth(d.getMonth() + n)
  return iso(d)
}
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000)
/** Monday of the week that holds `s`. */
export const weekStart = (s: string) => {
  const d = parse(s)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return iso(d)
}
export const longDate = (d: string) => parse(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
export const shortDay = (d: string) => parse(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/* ----------------------------- lessons ----------------------------- */

export const lessonsOnly = (notes: CoachNote[]) => notes.filter(n => n.kind === 'lesson')
export const doneLessons = (notes: CoachNote[]) => lessonsOnly(notes).filter(n => n.status === 'done' && n.date <= today())

/** Lesson numbers per student (1 = first completed lesson). */
export function lessonNumbers(notes: CoachNote[]) {
  const out = new Map<string, number>()
  const by = new Map<string, CoachNote[]>()
  for (const n of doneLessons(notes)) by.set(n.studentId, [...(by.get(n.studentId) ?? []), n])
  for (const list of by.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.createdAt.localeCompare(b.createdAt)).forEach((n, i) => out.set(n.id, i + 1))
  }
  return out
}

/** Planned lessons from today on, soonest first. */
export const upcoming = (notes: CoachNote[]) =>
  lessonsOnly(notes)
    .filter(n => n.status === 'planned' && n.date >= today())
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))

/* ----------------------------- packages ---------------------------- */

export interface PackageState {
  used: number
  left: number
  planned: number
  expired: boolean
  /** Days until it expires (negative once past). */
  daysLeft: number | null
  state: 'active' | 'finished' | 'expired' | 'closed'
  /** Warnings worth showing ("2 lessons left", "expires in 9 days"). */
  warn: string | null
}

export function packageState(p: CoachPackage, notes: CoachNote[]): PackageState {
  const mine = lessonsOnly(notes).filter(n => n.packageId === p.id)
  const used = mine.filter(n => n.status === 'done').length
  const planned = mine.filter(n => n.status === 'planned' && n.date >= today()).length
  const left = Math.max(0, p.sessions - used)
  const daysLeft = p.expiresOn ? daysBetween(today(), p.expiresOn) : null
  const expired = daysLeft != null && daysLeft < 0
  const state = p.closed ? 'closed' : left === 0 ? 'finished' : expired ? 'expired' : 'active'
  let warn: string | null = null
  if (state === 'active') {
    if (left <= 2) warn = `${left} lesson${left === 1 ? '' : 's'} left`
    if (daysLeft != null && daysLeft <= 14) warn = `${warn ? warn + ' · ' : ''}expires ${daysLeft === 0 ? 'today' : `in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`}`
  } else if (state === 'expired' && left > 0) warn = `Expired with ${left} lesson${left === 1 ? '' : 's'} unused`
  return { used, left, planned, expired, daysLeft, state, warn }
}

/** The package a new lesson counts towards (the oldest one still running). */
export function activePackage(packages: CoachPackage[], notes: CoachNote[], studentId?: string) {
  return packages
    .filter(p => (!studentId || p.studentId === studentId) && packageState(p, notes).state === 'active')
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
}

/* ----------------------------- practice ---------------------------- */

export const pct = (made: number | null, attempts: number | null) => (made != null && attempts ? Math.round((100 * made) / attempts) : null)

export interface DrillStats {
  week: number
  total: number
  last: PracticeLog | undefined
  best: number | null
  avg: number | null
  /** Average of the last 3 scored sessions minus the first 3 (percentage points). */
  trend: number | null
  hitGoal: number
  scored: number
  doneToday: boolean
}

export function drillStats(d: Drill, logs: PracticeLog[]): DrillStats {
  const mine = logs.filter(l => l.drillId === d.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  const wk = weekStart(today())
  const scores = mine.map(l => pct(l.made, l.attempts)).filter((x): x is number => x != null)
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)
  const trend = scores.length >= 4 ? (avg(scores.slice(0, 3)) ?? 0) - (avg(scores.slice(-3)) ?? 0) : null
  return {
    week: mine.filter(l => l.date >= wk).length,
    total: mine.length,
    last: mine[0],
    best: scores.length ? Math.max(...scores) : null,
    avg: avg(scores),
    trend,
    hitGoal: d.goal == null ? 0 : mine.filter(l => l.made != null && l.made >= d.goal!).length,
    scored: scores.length,
    doneToday: mine.some(l => l.date === today()),
  }
}

export interface WeekRow {
  start: string
  sessions: number
  target: number
}

/** Practice sessions per week against the weekly target of the drills that were running. */
export function weeklyPractice(drills: Drill[], logs: PracticeLog[], weeks = 8): WeekRow[] {
  const now = weekStart(today())
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(now, -7 * (weeks - 1 - i))
    const end = addDays(start, 7)
    const running = drills.filter(d => d.createdAt.slice(0, 10) < end && (!d.done || d.updatedAt.slice(0, 10) >= start))
    return {
      start,
      sessions: logs.filter(l => l.date >= start && l.date < end).length,
      target: running.reduce((n, d) => n + Math.min(d.perWeek, 7), 0),
    }
  })
}

/** Share of the weekly target met over the last `weeks` full and current weeks (0–100), or null with no targets. */
export function consistency(drills: Drill[], logs: PracticeLog[], weeks = 4) {
  const rows = weeklyPractice(drills, logs, weeks).filter(r => r.target > 0)
  if (!rows.length) return null
  const done = rows.reduce((n, r) => n + Math.min(r.sessions, r.target), 0)
  return Math.round((100 * done) / rows.reduce((n, r) => n + r.target, 0))
}

/* ---------------------------- performance --------------------------- */

export const avgScore = (a: Assessment | undefined) => {
  if (!a) return null
  const v = Object.values(a.scores).filter(x => x >= 1)
  return v.length ? Math.round((10 * v.reduce((p, q) => p + q, 0)) / v.length) / 10 : null
}

export function assessmentPair(list: Assessment[]) {
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
  const first = sorted.find(a => a.kind === 'initial') ?? sorted[0]
  const latest = sorted[sorted.length - 1]
  return { first, latest: latest && latest !== first ? latest : undefined, all: sorted }
}

/** Scoring average: the student's first 5 finished rounds against their latest 5. */
export function scoringChange(rounds: Round[]) {
  const all = analyse(rounds, { range: 'all', holes: 'all', course: 'all' })
  if (all.points.length < 6) return null
  const avg = (xs: typeof all.points) => xs.reduce((n, p) => n + (all.mixed ? p.toPar18 : p.toPar), 0) / xs.length
  const first = avg(all.points.slice(0, 5))
  const latest = avg(all.points.slice(-5))
  return { first, latest, better: first - latest, mixed: all.mixed }
}

/** Skills worked on across lessons, most often first. */
export function skillsCovered(notes: CoachNote[]) {
  const n = new Map<string, number>()
  for (const l of doneLessons(notes)) for (const s of l.skills) n.set(s, (n.get(s) ?? 0) + 1)
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))
}

/** Practice sessions waiting for the coach's review. */
export const pendingReview = (logs: PracticeLog[]) => logs.filter(l => !l.reviewedAt)

/* ----------------------------- timeline ----------------------------- */

export type TimelineKind = 'assessment' | 'package' | 'lesson' | 'planned' | 'drill' | 'practice' | 'review'
export interface TimelineItem {
  key: string
  kind: TimelineKind
  date: string
  title: string
  detail?: string
}

/** The student's development, oldest first (practice grouped by week). */
export function timeline(file: CoachingFile, studentId: string): TimelineItem[] {
  const of = <T extends { studentId: string }>(l: T[]) => l.filter(x => x.studentId === studentId)
  const notes = of(file.notes)
  const nums = lessonNumbers(notes)
  const items: TimelineItem[] = []
  for (const a of of(file.assessments)) {
    const s = avgScore(a)
    items.push({ key: 'a' + a.id, kind: 'assessment', date: a.date, title: a.kind === 'initial' ? 'Initial assessment' : 'Performance assessment', detail: [s != null ? `Average skill ${s}/10` : '', a.handicap != null ? `handicap ${a.handicap}` : '', a.improvements].filter(Boolean).join(' · ') })
  }
  for (const p of of(file.packages)) items.push({ key: 'p' + p.id, kind: 'package', date: p.startDate, title: `Started ${p.name}`, detail: p.focus || `${p.sessions} sessions` })
  for (const n of lessonsOnly(notes)) {
    if (n.status === 'cancelled') continue
    const planned = n.status === 'planned'
    items.push({ key: 'l' + n.id, kind: planned ? 'planned' : 'lesson', date: n.date, title: planned ? `Upcoming lesson${n.title ? ': ' + n.title : ''}` : `Lesson ${nums.get(n.id) ?? ''}${n.title ? ': ' + n.title : ''}`.replace('Lesson :', 'Lesson:'), detail: planned ? n.time ?? undefined : n.skills.join(', ') || n.body.slice(0, 100) })
  }
  const drills = of(file.drills)
  for (const d of drills) items.push({ key: 'd' + d.id, kind: 'drill', date: d.createdAt.slice(0, 10), title: `Practice assigned: ${d.title}`, detail: `${d.perWeek >= 7 ? 'Every day' : `${d.perWeek}× a week`}${d.attempts ? ` · target ${d.goal ?? '–'} of ${d.attempts}` : ''}` })
  const weeks = new Map<string, PracticeLog[]>()
  for (const l of of(file.logs)) weeks.set(weekStart(l.date), [...(weeks.get(weekStart(l.date)) ?? []), l])
  for (const [wk, list] of weeks) {
    const vids = list.filter(l => l.video).length
    const last = list.map(l => l.date).sort().pop()!
    items.push({ key: 'w' + wk, kind: 'practice', date: last, title: `Practice submitted: ${list.length} session${list.length === 1 ? '' : 's'}`, detail: `Week of ${shortDay(wk)}${vids ? ` · ${vids} with video` : ''}` })
    const reviewed = list.filter(l => l.reviewedAt && l.feedback)
    if (reviewed.length) {
      const at = reviewed.map(l => l.reviewedAt!).sort().pop()!
      items.push({ key: 'r' + wk, kind: 'review', date: iso(new Date(at)), title: 'Coach review', detail: reviewed.map(l => l.feedback).join(' · ').slice(0, 160) })
    }
  }
  const order: Record<TimelineKind, number> = { assessment: 0, package: 1, lesson: 2, drill: 3, practice: 4, review: 5, planned: 6 }
  return items.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind])
}
