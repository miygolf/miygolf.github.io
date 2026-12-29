import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CalendarClock, Check, ChevronLeft, ChevronRight, ClipboardList, Copy, Dumbbell, FileText, GraduationCap, KeyRound, MessageSquare, Pause, Pencil, Play, Plus, RefreshCw, Share2, Trash2, TrendingUp, UserMinus, Users, X } from 'lucide-react'
import { setSample, useCoachApi, useRemote } from '../hooks/useCoach'
import { markSeen, notesSeenAt, useNotices } from '../lib/notices'
import { PRICE, usePro } from '../lib/pro'
import { ProWall } from '../components/Pro'
import { useCourses, useProfile, useRounds } from '../hooks/useData'
import { defaultBag } from '../lib/clubs'
import { loggedHole, shotsOf } from '../lib/shots'
import { collect, focusList } from '../lib/shotlab'
import RoundReplay from '../components/RoundReplay'
import FocusCard from '../components/FocusCard'
import { listBookings } from '../lib/bookings'
import { useOnline } from '../hooks/useOnline'
import { analyse, improvement, type RangeKey } from '../lib/analytics'
import { blankNote, resetSampleCoach, today, type AssessmentDraft, type ClientEntry, type CoachApi, type CoachingFile, type CoachNote, type DrillDraft, type NoteDraft, type PackageDraft, type Student } from '../lib/coach'
import {
  addMonths, assessmentPair, avgScore, consistency, daysBetween, doneLessons, drillStats, lessonNumbers, lessonsOnly, PACKAGE_PRESETS, packageState, pendingReview, scoringChange, shortDay, timeline, upcoming, weeklyPractice, weekStart,
} from '../lib/programme'
import {
  AssessmentCard, AssessmentForm, blankAssessment, blankDrill, Change, DrillCard, DrillForm, LessonCard, LessonForm, PackageCard, PackageForm, SkillCompare, Stat, Tabs, Timeline, useTab, WeekDots, WeeklyBars,
} from '../components/coaching/parts'
import ProgressReport from '../components/coaching/ProgressReport'
import Payments from '../components/coaching/Payments'
import { fmt, formatHandicap, roundTotals } from '../lib/stats'
import { shortDate } from '../components/RoundList'
import StatsGrid from '../components/StatsGrid'
import TrendChart from '../components/TrendChart'
import ReportView from '../components/ReportView'
import SgBars, { SgBenchSwitch, SgScale } from '../components/SgBars'
import { benchNote, fmtSg, roundSg, SG_CATS, type Bench } from '../lib/sg'
import { useSgBench } from '../hooks/useSgBench'
import { NineTable } from '../components/ScoreTable'
import InsightList from '../components/Insights'
import { roundInsights } from '../lib/insights'
import { Badge, Button, ButtonLink, Card, EmptyState, Field, inputCls, NewBadge, Notice, PageHeader, SectionTitle, Spinner } from '../components/ui'

const back = (to: string, label: string) => (
  <Link to={to} className="no-print -ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
    <ChevronLeft className="size-4" aria-hidden /> {label}
  </Link>
)

const longDate = (d: string) => new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Shown when the data on screen is the copy kept on this phone. */
function Saved({ at, error, onRetry }: { at: string | null; error: string | null; onRetry: () => void }) {
  if (!error) return null
  return (
    <div className="mb-3">
      <Notice tone={at ? 'info' : 'error'}>
        {error} {at ? `Showing the copy saved on this phone (${new Date(at).toLocaleString()}).` : ''}{' '}
        <button type="button" className="font-semibold underline" onClick={onRetry}>
          Try again
        </button>
      </Notice>
    </div>
  )
}

function SampleBanner() {
  const nav = useNavigate()
  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-warn/30 bg-warn/10 px-3.5 py-2.5 text-sm text-warn" role="status">
      <span>Sample preview — made-up students. Nothing here is saved.</span>
      <button
        type="button"
        className="shrink-0 font-semibold underline"
        onClick={() => {
          setSample(false)
          resetSampleCoach()
          nav('/coaching')
        }}
      >
        Leave preview
      </button>
    </div>
  )
}

/** Writes need the cloud; the sample preview works offline. */
function useCanWrite(api: CoachApi) {
  const online = useOnline()
  return api.sample || online
}

/* ------------------------------------------------------------------ */

export default function Coaching() {
  const { api, reason } = useCoachApi()
  const profile = useProfile()
  const pro = usePro()
  const nav = useNavigate()
  const header = <PageHeader title="Coaching" subtitle="Coaches and students, connected by a coach code." />

  if (!api) {
    if (reason === 'loading') return <Spinner />
    return (
      <>
        {header}
        <Card>
          <h2 className="font-semibold text-white">How it works</h2>
          <ol className="mt-3 space-y-2.5 text-sm text-silver-300">
            {[
              'A coach with NGShot Pro gets a 6-letter coach code in this screen.',
              'The student types the code here and agrees to share.',
              'The coach then sees the student’s rounds and stats, writes lessons and comments, and makes reports. The student sees every lesson and can stop sharing at any time.',
            ].map((t, i) => (
              <li key={i} className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white/[0.08] text-xs font-bold text-white">{i + 1}</span>
                {t}
              </li>
            ))}
          </ol>
        </Card>
        <div className="mt-3">
          {reason === 'no-cloud' ? (
            <Notice>Coaching links two people’s accounts, so it needs cloud accounts. This version of the app has none set up yet (see the Supabase steps in the README). Everything else works on this phone.</Notice>
          ) : (
            <Card>
              <p className="text-sm text-silver-300">Sign in to connect with your coach or your students.</p>
              <ButtonLink to="/profile" variant="primary" className="mt-3 w-full">
                Sign in
              </ButtonLink>
            </Card>
          )}
        </div>
        <SectionTitle>Try it</SectionTitle>
        <Button
          className="w-full"
          onClick={() => {
            setSample(true)
            nav('/coaching', { replace: true })
          }}
        >
          <Users className="size-4" aria-hidden /> Preview coach tools with sample students
        </Button>
      </>
    )
  }

  const coach = api.sample || profile.role === 'coach'
  return (
    <>
      {header}
      {api.sample && <SampleBanner />}
      {coach && (api.sample || pro.canCoach ? <CoachSide api={api} /> : (
        <ProWall tool="coaching" note={pro.status.until ? 'Your students, lessons and bookings are all still here. They open again when you renew.' : undefined}>
          <button type="button" className="mt-4 w-full text-center text-sm font-semibold text-silver-200 underline underline-offset-2" onClick={() => (setSample(true), nav('/coaching', { replace: true }))}>Try it with sample students</button>
        </ProWall>
      ))}
      {!api.sample && <StudentSide api={api} fold={coach} />}
      {!coach && (
        <p className="mt-6 text-xs text-silver-500">
          Are you a coach? Choose “Coach” under <Link to="/profile" className="font-semibold text-silver-300 underline">Profile</Link> to get a coach code. The coach’s tools are part of <Link to="/pro" className="font-semibold text-silver-300 underline">NGShot Pro</Link>.
        </p>
      )}
    </>
  )
}

/* ---------------------------- coach side ---------------------------- */

function CoachCode({ api }: { api: CoachApi }) {
  const code = useRemote(`${api.userId}.code`, () => api.myCode(), !api.sample)
  const canWrite = useCanWrite(api)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const make = async (again: boolean) => {
    if (again && !confirm('Make a new code? The old code stops working. Students already connected stay connected.')) return
    setBusy(true)
    setErr(null)
    try {
      await api.newCode()
      code.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const text = (c: string) => `My NGShot coach code is ${c}. In the NGShot app (${location.origin}${import.meta.env.BASE_URL}), open Coaching and type it in to share your rounds with me.`
  const share = async (c: string) => {
    if (navigator.share) return void navigator.share({ title: 'NGShot coach code', text: text(c) }).catch(() => {})
    await navigator.clipboard?.writeText(text(c))
    setCopied(true)
  }

  return (
    <Card>
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-silver-400">
        <KeyRound className="size-3.5" aria-hidden /> Your coach code
      </div>
      {code.loading && code.data === undefined ? (
        <Spinner />
      ) : code.data ? (
        <>
          <div className="tabular mt-2 font-mono text-4xl font-bold tracking-[0.3em] text-white" aria-label={`Coach code ${code.data.split('').join(' ')}`}>
            {code.data}
          </div>
          <p className="mt-1 text-xs text-silver-500">Give this to your students. They type it in Coaching on their phone.</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Button
              onClick={async () => {
                await navigator.clipboard?.writeText(code.data!)
                setCopied(true)
              }}
            >
              <Copy className="size-4" aria-hidden /> {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button onClick={() => share(code.data!)}>
              <Share2 className="size-4" aria-hidden /> Share
            </Button>
            <Button onClick={() => make(true)} disabled={busy || !canWrite || api.sample}>
              <RefreshCw className="size-4" aria-hidden /> New
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-silver-300">You don’t have a coach code yet.</p>
          <Button variant="primary" className="mt-3 w-full" onClick={() => make(false)} disabled={busy || !canWrite}>
            {busy ? 'Please wait…' : 'Get my coach code'}
          </Button>
        </>
      )}
      {(err || code.error) && <div className="mt-3"><Notice tone="error">{err ?? code.error}</Notice></div>}
    </Card>
  )
}

function studentLine(s: Student) {
  const a = analyse(s.rounds, { range: '5', holes: 'all', course: 'all' })
  const ch = a.previous ? improvement(a.stats.scoringAvg, a.previous.stats.scoringAvg, 'lower') : null
  return { a, ch, last: a.points.length ? a.points[a.points.length - 1].playedAt : null, finished: analyse(s.rounds, { range: 'all', holes: 'all', course: 'all' }).points.length }
}

function UpdateNeeded() {
  return (
    <div className="mb-3">
      <Notice tone="info">
        New coaching tools (programmes, practice, assessments) need a one-time database update: run <b>006_coaching_programme.sql</b> in Supabase → SQL Editor. Your existing students and lessons are safe.
      </Notice>
    </div>
  )
}

interface Attention {
  key: string
  studentId: string
  name: string
  text: string
  tab: string
  weight: number
}

/** What needs the coach's eye, per student. */
function attentionList(students: Student[], file: CoachingFile): Attention[] {
  const out: Attention[] = []
  const t = today()
  for (const s of students) {
    const mine = <T extends { studentId: string }>(l: T[]) => l.filter(x => x.studentId === s.id)
    const logs = mine(file.logs)
    const pend = pendingReview(logs)
    if (pend.length) out.push({ key: 'r' + s.id, studentId: s.id, name: s.name, text: `${pend.length} practice session${pend.length === 1 ? '' : 's'} to review${pend.some(l => l.video) ? ' (with video)' : ''}`, tab: 'practice', weight: 0 })
    for (const p of mine(file.packages)) {
      const st = packageState(p, file.notes)
      if (st.warn) out.push({ key: 'p' + p.id, studentId: s.id, name: s.name, text: `${p.name}: ${st.warn}`, tab: 'lessons', weight: 1 })
    }
    if (!mine(file.assessments).length) out.push({ key: 'a' + s.id, studentId: s.id, name: s.name, text: 'No initial assessment yet', tab: 'assess', weight: 3 })
    const active = mine(file.drills).filter(d => !d.done)
    const lastLog = logs.map(l => l.date).sort().pop()
    if (active.length && (!lastLog || daysBetween(lastLog, t) >= 7) && active.some(d => daysBetween(d.createdAt.slice(0, 10), t) >= 7)) out.push({ key: 'q' + s.id, studentId: s.id, name: s.name, text: lastLog ? `No practice logged for ${daysBetween(lastLog, t)} days` : 'Has not logged any practice yet', tab: 'practice', weight: 2 })
  }
  return out.sort((a, b) => a.weight - b.weight)
}

/** Students who asked to join (approve / decline) and students the coach has paused (reactivate / remove). */
function ClientRequests({ api, clients, onChange }: { api: CoachApi; clients: ClientEntry[]; onChange: () => void }) {
  const canWrite = useCanWrite(api)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const pending = clients.filter(c => c.status === 'pending')
  const paused = clients.filter(c => c.status === 'suspended')
  if (!pending.length && !paused.length) return null
  const run = async (id: string, what: () => Promise<void>) => {
    setBusy(id)
    setErr(null)
    try {
      await what()
      onChange()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  const decline = (c: ClientEntry) => {
    if (!confirm(`Decline ${c.name}? They will see that the request ended and can ask again with your code.`)) return
    return run(c.id, () => api.removeStudent(c.id))
  }
  const row = (c: ClientEntry, actions: ReactNode, note: string) => (
    <Card as="li" key={c.id} className="!py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-semibold text-white">{c.name}</div>
          <div className="text-xs text-silver-400">{[c.homeClub, note].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="flex shrink-0 gap-2">{actions}</div>
      </div>
    </Card>
  )
  return (
    <>
      {pending.length > 0 && (
        <>
          <SectionTitle>Requests to join ({pending.length})</SectionTitle>
          <p className="mb-2 text-xs text-silver-400">You see only a name until you approve. Approving lets you see their profile, rounds and practice.</p>
          <ul className="space-y-2">
            {pending.map(c =>
              row(
                c,
                <>
                  <Button variant="primary" className="!h-10 !px-3 text-sm" disabled={!canWrite || busy === c.id} onClick={() => run(c.id, () => api.setClientStatus(c.id, 'approved'))} aria-label={`Approve ${c.name}`}>
                    <Check className="size-4" aria-hidden /> Approve
                  </Button>
                  <Button variant="danger" className="!h-10 !px-3 text-sm" disabled={!canWrite || busy === c.id} onClick={() => decline(c)} aria-label={`Decline ${c.name}`}>
                    <X className="size-4" aria-hidden /> Decline
                  </Button>
                </>,
                `asked ${shortDate(c.requestedAt)}`,
              ),
            )}
          </ul>
        </>
      )}
      {paused.length > 0 && (
        <>
          <SectionTitle>Paused ({paused.length})</SectionTitle>
          <ul className="space-y-2">
            {paused.map(c =>
              row(
                c,
                <Button variant="secondary" className="!h-10 !px-3 text-sm" disabled={!canWrite || busy === c.id} onClick={() => run(c.id, () => api.setClientStatus(c.id, 'approved'))} aria-label={`Reactivate ${c.name}`}>
                  <Play className="size-4" aria-hidden /> Reactivate
                </Button>,
                c.decidedAt ? `paused ${shortDate(c.decidedAt)}` : 'paused',
              ),
            )}
          </ul>
        </>
      )}
      {err && <div className="mt-2"><Notice tone="error">{err}</Notice></div>}
    </>
  )
}

/** Link to the booking requests, with the number waiting for an answer. */
function BookingsLink({ api }: { api: CoachApi }) {
  const bookings = useRemote(`${api.userId}.bookings`, () => listBookings(), true)
  const waiting = (bookings.data ?? []).filter(b => b.status === 'requested' && new Date(b.endsAt) > new Date()).length
  return (
    <ButtonLink to="/coaching/bookings" variant={waiting ? 'primary' : 'secondary'} className="mb-4 w-full">
      <CalendarClock className="size-4" aria-hidden /> Bookings{waiting ? ` · ${waiting} waiting` : ''}
    </ButtonLink>
  )
}

function CoachSide({ api }: { api: CoachApi }) {
  const students = useRemote(`${api.userId}.students`, () => api.students(), !api.sample)
  const clients = useRemote(`${api.userId}.clients`, () => api.clients(), !api.sample)
  const file = useRemote(`${api.userId}.coachFile`, () => api.coachFile(), !api.sample)
  const { perStudent } = useNotices()
  useEffect(() => {
    if (!api.sample) markSeen(api.userId, { links: true })
  }, [api])
  const list = students.data ?? []
  const f = file.data
  const reload = () => (students.reload(), file.reload(), clients.reload())

  const done = f ? doneLessons(f.notes) : []
  const month = today().slice(0, 7)
  const next = f ? upcoming(f.notes).filter(n => list.some(s => s.id === n.studentId)) : []
  const pending = f ? pendingReview(f.logs).filter(l => list.some(s => s.id === l.studentId)) : []
  const attention = f ? attentionList(list, f) : []
  const name = (id: string) => list.find(s => s.id === id)?.name ?? 'Student'
  const withProgramme = f ? new Set(f.packages.filter(p => packageState(p, f.notes).state === 'active').map(p => p.studentId)).size : 0

  return (
    <>
      {f?.needsUpdate && <UpdateNeeded />}
      {!api.sample && <BookingsLink api={api} />}
      {!api.sample && clients.data && <ClientRequests api={api} clients={clients.data} onChange={reload} />}
      {list.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Active students" value={list.length} hint={withProgramme ? `${withProgramme} on a programme` : 'Linked to you'} />
            <Stat label="Lessons done" value={done.filter(n => n.date.startsWith(month)).length} hint={`this month · ${done.length} in all`} />
            <Stat label="Upcoming lessons" value={next.length} hint={next[0] ? `next ${shortDay(next[0].date)}${next[0].time ? ' ' + next[0].time : ''}` : 'none booked'} />
            <Stat label="To review" value={pending.length} hint={`practice from ${new Set(pending.map(l => l.studentId)).size} student${new Set(pending.map(l => l.studentId)).size === 1 ? '' : 's'}`} />
          </div>

          {next.length > 0 && (
            <>
              <SectionTitle>Upcoming lessons</SectionTitle>
              <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
                {next.slice(0, 5).map(n => (
                  <li key={n.id}>
                    <Link to={`/coaching/students/${n.studentId}?tab=lessons`} className="flex items-center gap-3 px-4 py-3 active:bg-white/[0.03]">
                      <span className="grid w-12 shrink-0 text-center">
                        <span className="text-[11px] uppercase text-silver-400">{new Date(n.date + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' })}</span>
                        <span className="tabular text-lg font-semibold leading-tight text-white">{new Date(n.date + 'T12:00').getDate()}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-white">{name(n.studentId)}</span>
                        <span className="block truncate text-xs text-silver-400">{[n.time, n.durationMin ? `${n.durationMin} min` : '', n.title].filter(Boolean).join(' · ')}</span>
                      </span>
                      <ChevronRight className="size-4 text-silver-500" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}

          {attention.length > 0 && (
            <>
              <SectionTitle>Needs your attention</SectionTitle>
              <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
                {attention.slice(0, 8).map(a => (
                  <li key={a.key}>
                    <Link to={`/coaching/students/${a.studentId}?tab=${a.tab}`} className="flex items-center gap-3 px-4 py-3 active:bg-white/[0.03]">
                      <span className={`size-2 shrink-0 rounded-full ${a.weight === 0 ? 'bg-white' : 'bg-warn'}`} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-white">{a.name}</span>
                        <span className="block text-xs text-silver-400">{a.text}</span>
                      </span>
                      <ChevronRight className="size-4 text-silver-500" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <SectionTitle
        action={
          <button type="button" onClick={reload} className="inline-flex items-center gap-1 text-xs font-semibold text-silver-300" aria-label="Refresh students">
            <RefreshCw className={`size-3.5 ${students.loading || file.loading ? 'animate-spin' : ''}`} aria-hidden /> Refresh
          </button>
        }
      >
        My students
      </SectionTitle>
      <Saved at={students.savedAt} error={students.error} onRetry={reload} />
      {students.data === undefined ? (
        students.loading ? <Spinner /> : null
      ) : list.length === 0 ? (
        <EmptyState icon={<Users className="size-5" />} title="No students yet" body="Give students your coach code (below). When they type it in Coaching on their phone, their request appears here for you to approve." />
      ) : (
        <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
          {list.map(s => {
            const { a, ch, last, finished } = studentLine(s)
            const mine = <T extends { studentId: string }>(l: T[] = []) => l.filter(x => x.studentId === s.id)
            const cons = f ? consistency(mine(f.drills), mine(f.logs)) : null
            const pair = f ? assessmentPair(mine(f.assessments)) : null
            const skill = pair?.latest ? (avgScore(pair.latest) ?? 0) - (avgScore(pair.first) ?? 0) : null
            const extra = [cons != null ? `practice ${cons}%` : '', skill != null ? `skills ${skill >= 0 ? '+' : ''}${skill.toFixed(1)}` : ''].filter(Boolean).join(' · ')
            return (
              <li key={s.id}>
                <Link to={`/coaching/students/${s.id}`} className="flex items-center gap-3 px-4 py-3.5 active:bg-white/[0.03]">
                  <div className="grid size-11 shrink-0 place-items-center rounded-full bg-ink-800 text-sm font-bold text-silver-100">
                    {s.name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold text-white">{s.name}</span>
                      {s.sample && <Badge>Sample</Badge>}
                      {!api.sample && <NewBadge count={perStudent[s.id] ?? 0} />}
                    </div>
                    <div className="mt-0.5 text-xs text-silver-400">
                      {s.handicap != null ? `HCP ${formatHandicap(s.handicap)} · ` : ''}
                      {finished} round{finished === 1 ? '' : 's'}
                      {last ? ` · last ${shortDate(last)}` : ''}
                    </div>
                    {extra && <div className="mt-0.5 text-xs text-silver-500">{extra}</div>}
                  </div>
                  <div className="text-right">
                    <div className="tabular text-lg font-semibold leading-none text-white">{fmt.num(a.stats.scoringAvg)}</div>
                    <div className="mt-1 text-[11px] text-silver-500">
                      {ch == null ? 'avg, last 5' : Math.abs(ch) < 0.05 ? 'same' : `${ch > 0 ? '▲' : '▼'} ${Math.abs(ch).toFixed(1)} ${ch > 0 ? 'better' : 'worse'}`}
                    </div>
                  </div>
                  <ChevronRight className="size-4 text-silver-500" aria-hidden />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {list.length > 0 && !api.sample && (
        <p className="mt-2 text-xs text-silver-500">Scoring average of each student’s last 5 finished rounds; practice = share of weekly practice targets met (last 4 weeks); skills = change in average skill score since the first assessment.</p>
      )}
      <SectionTitle>Add students</SectionTitle>
      <CoachCode api={api} />
    </>
  )
}

/* --------------------------- student side --------------------------- */

const STUDENT_TABS = ['overview', 'practice', 'lessons', 'progress'] as const

function StudentSide({ api, fold }: { api: CoachApi; fold?: boolean }) {
  const coaches = useRemote(`${api.userId}.myCoaches`, () => api.myCoaches())
  const file = useRemote(`${api.userId}.myFile`, () => api.myFile())
  const profile = useProfile()
  const myRounds = useRounds()
  const canWrite = useCanWrite(api)
  const [tab, setTab] = useTab(STUDENT_TABS, 'overview')
  // Lessons newer than the last visit get a "New" tag; this visit then counts as seen.
  const [seenBefore] = useState(() => (api.sample ? '' : notesSeenAt(api.userId)))
  useEffect(() => {
    if (!api.sample) markSeen(api.userId, { notes: true })
  }, [api, file.data])
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)

  const link = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const c = await api.linkCoach(code)
      setCode('')
      setMsg({
        tone: 'success',
        text: c.status === 'approved' ? `You’re now sharing your rounds with ${c.name}.` : `Request sent to ${c.name}. Nothing is shared until they approve it.`,
      })
      coaches.reload()
      file.reload()
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }
  const stop = async (id: string, name: string) => {
    const waiting = coaches.data?.find(c => c.id === id)?.status === 'pending'
    if (!confirm(waiting ? `Cancel your request to ${name}?` : `Stop sharing with ${name}? They will no longer see your rounds or practice. You keep their lessons and drills.`)) return
    try {
      await api.stopSharing(id)
      coaches.reload()
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }

  const f = file.data
  const linked = !!coaches.data && coaches.data.length > 0
  const hasProgramme = !!f && (f.notes.length + f.drills.length + f.packages.length + f.assessments.length > 0)

  const coachCard = (
    <Card>
      <form onSubmit={link} className="space-y-3">
        <Field label="Coach code" hint="6 letters and numbers, from your coach">
          <input
            className={`${inputCls} font-mono text-lg uppercase tracking-[0.3em]`}
            value={code}
            onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            inputMode="text"
            placeholder="ABC123"
          />
        </Field>
        <p className="text-xs text-silver-400">
          Your coach has to approve your request first. Once they do, they see your profile (name, handicap, home club, clubs), all the rounds and shots your phone syncs, and the practice you log. You can stop sharing at any time.
        </p>
        <Button type="submit" variant="primary" className="w-full" disabled={busy || code.length !== 6 || !canWrite}>
          {busy ? 'Please wait…' : 'Ask to join this coach'}
        </Button>
        {!canWrite && <p className="text-xs text-warn">You’re offline. Connect to the internet to add a coach.</p>}
      </form>
    </Card>
  )

  const pro = usePro()
  const coachBlock = (
    <>
      <SectionTitle>My coach</SectionTitle>
      {!fold && !linked && !pro.open && pro.known && <p className="mb-3 text-sm text-silver-300">Coaching is part of <Link to="/pro" className="font-semibold text-white underline underline-offset-2">NGShot Pro</Link> (RM {PRICE} a year for coaches). With a code from your coach you use it with them for free.</p>}
      <Saved at={coaches.savedAt} error={coaches.error} onRetry={coaches.reload} />
      {linked && (
        <ul className="mb-3 space-y-2">
          {coaches.data!.map(c => (
            <Card as="li" key={c.id} className="flex items-center justify-between gap-3 !py-3">
              <div className="min-w-0">
                <div className="truncate font-semibold text-white">{c.name}</div>
                <div className={`text-xs ${c.status === 'approved' ? 'text-silver-400' : 'text-warn'}`}>
                  {c.status === 'pending' ? 'Waiting for your coach to approve' : c.status === 'suspended' ? 'Paused by your coach' : `Sharing since ${shortDate(c.linkedAt)}`}
                </div>
              </div>
              <Button variant="danger" className="!h-10 shrink-0 !px-3 text-sm" onClick={() => stop(c.id, c.name)} disabled={!canWrite}>
                <UserMinus className="size-4" aria-hidden /> {c.status === 'pending' ? 'Cancel request' : 'Stop sharing'}
              </Button>
            </Card>
          ))}
        </ul>
      )}
      {coaches.data?.some(c => c.status === 'approved') && (
        <ButtonLink to="/coaching/bookings" variant="primary" className="mb-3 w-full">
          <CalendarClock className="size-4" aria-hidden /> Book a lesson
        </ButtonLink>
      )}
      {linked || fold ? (
        <details className="group">
          <summary className="cursor-pointer list-none text-sm font-semibold text-silver-300">
            <span className="inline-flex items-center gap-1">
              <Plus className="size-4" aria-hidden /> {linked ? 'Add another coach' : 'Add a coach of your own'}
            </span>
          </summary>
          <div className="mt-3">{coachCard}</div>
        </details>
      ) : (
        coachCard
      )}
      {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
    </>
  )

  if (!hasProgramme) {
    return (
      <>
        {coachBlock}
        <Saved at={file.savedAt} error={file.error} onRetry={file.reload} />
        {!fold && linked && f && (
          <div className="mt-6">
            <EmptyState icon={<ClipboardList className="size-5" />} title="Your programme starts here" body="Lessons, practice drills and assessments from your coach will show here." />
          </div>
        )}
        {file.loading && f === undefined && <Spinner />}
      </>
    )
  }

  const nums = lessonNumbers(f.notes)
  const lessons = lessonsOnly(f.notes)
  const done = doneLessons(f.notes)
  const next = upcoming(f.notes)[0]
  const comments = f.notes.filter(n => n.kind === 'comment')
  const activeDrills = f.drills.filter(d => !d.done)
  const finishedDrills = f.drills.filter(d => d.done)
  const wk = weekStart(today())
  const weekDone = f.logs.filter(l => l.date >= wk).length
  const weekTarget = activeDrills.reduce((n, d) => n + Math.min(d.perWeek, 7), 0)
  const cons = consistency(f.drills, f.logs)
  const programmes = f.packages.filter(p => packageState(p, f.notes).state === 'active')
  const pair = assessmentPair(f.assessments)
  const skillCh = pair.latest ? (avgScore(pair.latest) ?? 0) - (avgScore(pair.first) ?? 0) : null
  const sc = scoringChange(myRounds ?? [])
  const reviews = f.logs.filter(l => l.reviewedAt && l.feedback).slice(0, 3)
  const lastLesson = done[0]
  const drillOf = (id: string) => f.drills.find(d => d.id === id)
  const lessonOf = (id: string | null) => (id ? f.notes.find(n => n.id === id) : undefined)
  const newCount = (f.notes.filter(n => n.createdAt > seenBefore).length + f.drills.filter(d => d.createdAt > seenBefore).length) || 0

  return (
    <>
      <SectionTitle>My programme</SectionTitle>
      {f.needsUpdate && <UpdateNeeded />}
      <Saved at={file.savedAt} error={file.error} onRetry={file.reload} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[{ id: 'overview', label: 'Overview' }, { id: 'practice', label: 'Practice' }, { id: 'lessons', label: 'Lessons' }, { id: 'progress', label: 'Progress' }]}
        counts={{ practice: activeDrills.filter(d => drillStats(d, f.logs).week < d.perWeek).length, lessons: tab === 'lessons' ? 0 : newCount }}
      />

      {tab === 'overview' && (
        <>
          {programmes.map(p => (
            <div key={p.id} className="mb-3">
              <PackageCard pkg={p} notes={f.notes} />
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Lessons done" value={done.length} hint={programmes[0] ? `${packageState(programmes[0], f.notes).left} left in programme` : undefined} />
            <Stat label="This week" value={weekTarget ? `${weekDone}/${weekTarget}` : weekDone} hint={weekTarget ? 'practice sessions' : 'sessions logged'} />
            <Stat label="Consistency" value={cons != null ? `${cons}%` : '–'} hint="targets met, 4 weeks" />
            <Stat label="Skills" value={pair.latest ? avgScore(pair.latest) ?? '–' : avgScore(pair.first) ?? '–'} hint={skillCh != null ? <Change value={skillCh} unit=" since start" /> : 'average /10'} />
          </div>

          {next && (
            <>
              <SectionTitle>Upcoming lesson</SectionTitle>
              <ul><LessonCard n={next} api={api} pkg={f.packages.find(p => p.id === next.packageId)} /></ul>
            </>
          )}

          {activeDrills.length > 0 && (
            <>
              <SectionTitle action={<button type="button" className="text-xs font-semibold text-silver-300" onClick={() => setTab('practice')}>Open practice</button>}>Assigned practice</SectionTitle>
              <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
                {activeDrills.map(d => {
                  const st = drillStats(d, f.logs)
                  return (
                    <li key={d.id}>
                      <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-white/[0.03]" onClick={() => setTab('practice')}>
                        <Dumbbell className="size-4 shrink-0 text-silver-400" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-white">{d.title}</span>
                          <WeekDots done={st.week} target={d.perWeek} />
                        </span>
                        {st.doneToday ? <Badge tone="good">Done today</Badge> : <ChevronRight className="size-4 text-silver-500" aria-hidden />}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          {(reviews.length > 0 || lastLesson || comments.length > 0) && (
            <>
              <SectionTitle>Coach feedback</SectionTitle>
              <ul className="space-y-2">
                {lastLesson && (
                  <Card as="li">
                    <div className="text-xs text-silver-500">Lesson {nums.get(lastLesson.id)}{lastLesson.title ? `: ${lastLesson.title}` : ''} · {shortDate(lastLesson.date)}{lastLesson.coachName ? ` · ${lastLesson.coachName}` : ''}</div>
                    {!lastLesson.corrections && !lastLesson.objectives && !lastLesson.homework && lastLesson.body && <p className="mt-1 text-sm text-silver-200">{lastLesson.body}</p>}
                    {lastLesson.corrections && <p className="mt-1 text-sm text-silver-200"><b className="text-white">Work on: </b>{lastLesson.corrections}</p>}
                    {lastLesson.homework && <p className="mt-1 text-sm text-silver-200"><b className="text-white">Practice: </b>{lastLesson.homework}</p>}
                    {lastLesson.objectives && <p className="mt-1 text-sm text-silver-200"><b className="text-white">Next lesson: </b>{lastLesson.objectives}</p>}
                  </Card>
                )}
                {comments.slice(0, 2).map(c => (
                  <Card as="li" key={c.id}>
                    <div className="text-xs text-silver-500">
                      Round comment · {shortDate(c.date)}{c.coachName ? ` · ${c.coachName}` : ''}
                      {c.roundId && <> · <Link to={`/rounds/${c.roundId}`} className="font-semibold text-silver-300 underline">See round</Link></>}
                    </div>
                    <p className="mt-1 text-sm text-silver-200">{c.body}</p>
                  </Card>
                ))}
                {reviews.map(l => (
                  <Card as="li" key={l.id}>
                    <div className="text-xs text-silver-500">Practice review · {drillOf(l.drillId)?.title} · {shortDay(l.date)}</div>
                    <p className="mt-1 text-sm text-silver-200">{l.feedback}</p>
                  </Card>
                ))}
              </ul>
            </>
          )}

          {(pair.latest || sc) && (
            <>
              <SectionTitle>Performance improvements</SectionTitle>
              <Card>
                <dl className="space-y-2 text-sm">
                  {pair.latest && (
                    <div className="flex justify-between gap-3"><dt className="text-silver-300">Average skill score</dt><dd className="tabular text-white">{avgScore(pair.first)} → {avgScore(pair.latest)} <Change value={skillCh} /></dd></div>
                  )}
                  {pair.latest?.handicap != null && pair.first?.handicap != null && (
                    <div className="flex justify-between gap-3"><dt className="text-silver-300">Handicap (assessed)</dt><dd className="tabular text-white">{pair.first.handicap} → {pair.latest.handicap} <Change value={pair.latest.handicap - pair.first.handicap} better="down" /></dd></div>
                  )}
                  {sc && (
                    <div className="flex justify-between gap-3"><dt className="text-silver-300">Score to par{sc.mixed ? ' (per 18)' : ''}, first 5 → last 5</dt><dd className="tabular text-white">{sc.first.toFixed(1)} → {sc.latest.toFixed(1)} <Change value={-sc.better} better="down" /></dd></div>
                  )}
                </dl>
              </Card>
            </>
          )}
          <ButtonLink to="/coaching/progress" className="mt-4 w-full">
            <FileText className="size-4" aria-hidden /> My progress report
          </ButtonLink>
        </>
      )}

      {tab === 'practice' && (
        <>
          {activeDrills.length === 0 ? (
            <EmptyState icon={<Dumbbell className="size-5" />} title="No practice assigned" body="When your coach assigns drills, they appear here with targets. Log each session and your coach will review it." />
          ) : (
            <ul className="space-y-3">
              {activeDrills.map(d => <DrillCard key={d.id} drill={d} logs={f.logs} api={api} mode="student" canWrite={canWrite} onChanged={file.reload} lesson={lessonOf(d.lessonId)} />)}
            </ul>
          )}
          {finishedDrills.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer list-none text-sm font-semibold text-silver-300">Finished drills ({finishedDrills.length})</summary>
              <ul className="mt-3 space-y-3">
                {finishedDrills.map(d => <DrillCard key={d.id} drill={d} logs={f.logs} api={api} mode="student" canWrite={canWrite} onChanged={file.reload} />)}
              </ul>
            </details>
          )}
          {f.drills.length > 0 && (
            <Card className="mt-4">
              <h3 className="mb-3 font-semibold text-white">Weekly practice</h3>
              <WeeklyBars rows={weeklyPractice(f.drills, f.logs)} />
            </Card>
          )}
        </>
      )}

      {tab === 'lessons' && (
        <>
          {lessons.length === 0 ? (
            <EmptyState icon={<ClipboardList className="size-5" />} title="No lessons yet" body="Lessons from your coach will show here." />
          ) : (
            <ul className="space-y-2">
              {lessons.map(n => <LessonCard key={n.id} n={n} number={nums.get(n.id)} api={api} isNew={!!seenBefore && n.createdAt > seenBefore} pkg={f.packages.find(p => p.id === n.packageId)} drills={f.drills.filter(d => d.lessonId === n.id)} />)}
            </ul>
          )}
          {comments.length > 0 && (
            <>
              <SectionTitle>Comments on my rounds</SectionTitle>
              <NoteList notes={comments} showCoach linkRounds newSince={seenBefore} />
            </>
          )}
          {f.packages.length > 0 && (
            <>
              <SectionTitle>Programmes</SectionTitle>
              <ul className="space-y-2">{f.packages.map(p => <li key={p.id}><PackageCard pkg={p} notes={f.notes} /></li>)}</ul>
              {!api.sample && <Payments userId={api.userId} packages={f.packages} />}
            </>
          )}
        </>
      )}

      {tab === 'progress' && (
        <>
          {f.assessments.length > 0 ? (
            <Card>
              <h3 className="mb-3 font-semibold text-white">Skill assessment</h3>
              <SkillCompare list={f.assessments} />
            </Card>
          ) : (
            <EmptyState icon={<GraduationCap className="size-5" />} title="No assessment yet" body="Your coach’s skill assessments will show here, so you can see how you improve." />
          )}
          {f.assessments.length > 0 && (
            <ul className="mt-3 space-y-2">{f.assessments.map(a => <AssessmentCard key={a.id} a={a} />)}</ul>
          )}
          <SectionTitle>My development timeline</SectionTitle>
          <Timeline items={timeline(f, api.userId)} />
          <ButtonLink to="/coaching/progress" className="mt-2 w-full">
            <FileText className="size-4" aria-hidden /> My progress report
          </ButtonLink>
        </>
      )}

      <div className="mt-8">{coachBlock}</div>
      <p className="mt-6 text-xs text-silver-500">{profile.fullName ? `Signed in as ${profile.fullName}. ` : ''}A copy is kept on this phone for reading offline.</p>
    </>
  )
}


/* ------------------------------ notes ------------------------------ */

function NoteList({ notes, showCoach, linkRounds, newSince, onEdit, onDelete }: { notes: CoachNote[]; showCoach?: boolean; linkRounds?: boolean; newSince?: string; onEdit?: (n: CoachNote) => void; onDelete?: (n: CoachNote) => void }) {
  return (
    <ul className="space-y-2">
      {notes.map(n => (
        <Card as="li" key={n.id}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {n.kind === 'lesson' ? <ClipboardList className="size-4 shrink-0 text-silver-400" aria-hidden /> : <MessageSquare className="size-4 shrink-0 text-silver-400" aria-hidden />}
                <span className="font-semibold text-white">{n.title || (n.kind === 'lesson' ? 'Lesson' : 'Comment on a round')}</span>
                {newSince && n.createdAt > newSince && <Badge>New</Badge>}
              </div>
              <div className="mt-0.5 text-xs text-silver-500">
                {longDate(n.date)}
                {showCoach && n.coachName ? ` · ${n.coachName}` : ''}
                {n.kind === 'comment' && n.roundId && linkRounds ? (
                  <>
                    {' · '}
                    <Link to={`/rounds/${n.roundId}`} className="font-semibold text-silver-300 underline">
                      See round
                    </Link>
                  </>
                ) : null}
              </div>
            </div>
            {(onEdit || onDelete) && (
              <div className="flex shrink-0 gap-1">
                {onEdit && (
                  <button type="button" className="grid size-9 place-items-center rounded-lg text-silver-300 active:bg-white/5" onClick={() => onEdit(n)} aria-label={`Edit ${n.title || 'note'}`}>
                    <Pencil className="size-4" aria-hidden />
                  </button>
                )}
                {onDelete && (
                  <button type="button" className="grid size-9 place-items-center rounded-lg text-bad active:bg-bad/10" onClick={() => onDelete(n)} aria-label={`Delete ${n.title || 'note'}`}>
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                )}
              </div>
            )}
          </div>
          {n.body && <p className="mt-2 whitespace-pre-line text-sm text-silver-200">{n.body}</p>}
          {n.homework && (
            <p className="mt-2 rounded-lg bg-ink-850 px-3 py-2 text-sm text-silver-200">
              <b className="text-white">Practice: </b>
              {n.homework}
            </p>
          )}
        </Card>
      ))}
    </ul>
  )
}

function NoteForm({ draft, onSave, onCancel, disabled }: { draft: NoteDraft; onSave: (d: NoteDraft) => Promise<void>; onCancel: () => void; disabled?: boolean }) {
  const [d, setD] = useState(draft)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const lesson = d.kind === 'lesson'
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      await onSave(d)
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x))
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      {lesson && (
        <div className="grid grid-cols-[9.5rem_1fr] gap-3">
          <Field label="Date">
            <input type="date" className={inputCls} value={d.date} max={today()} onChange={e => setD({ ...d, date: e.target.value || today() })} required />
          </Field>
          <Field label="Topic">
            <input className={inputCls} value={d.title} maxLength={120} onChange={e => setD({ ...d, title: e.target.value })} placeholder="e.g. Wedge distances" required />
          </Field>
        </div>
      )}
      <Field label={lesson ? 'What we worked on' : 'Comment'}>
        <textarea className={`${inputCls} h-auto min-h-24 py-3`} value={d.body} maxLength={5000} onChange={e => setD({ ...d, body: e.target.value })} required={!lesson} />
      </Field>
      {lesson && (
        <Field label="Practice before next lesson" hint="Optional — the student sees this">
          <textarea className={`${inputCls} h-auto min-h-16 py-3`} value={d.homework} maxLength={2000} onChange={e => setD({ ...d, homework: e.target.value })} />
        </Field>
      )}
      {err && <Notice tone="error">{err}</Notice>}
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy || disabled}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </form>
  )
}

/* -------------------------- student detail -------------------------- */

function useStudent(api: CoachApi | null, id: string) {
  const students = useRemote(api ? `${api.userId}.students` : null, () => api!.students(), !api?.sample)
  const file = useRemote(api ? `${api.userId}.file.${id}` : null, () => api!.fileFor(id), !api?.sample)
  return { students, file, student: students.data?.find(s => s.id === id) }
}

function NeedsApi({ reason, children }: { reason: string | null; children: ReactNode }) {
  if (reason === 'loading') return <Spinner />
  return (
    <>
      {back('/coaching', 'Coaching')}
      <EmptyState icon={<Users className="size-5" />} title="Not available" body={reason === 'signed-out' ? 'Sign in to see your students.' : 'Coaching needs cloud accounts, or open the sample preview from Coaching.'} />
      {children}
    </>
  )
}

const COACH_TABS = ['overview', 'lessons', 'practice', 'assess', 'timeline', 'rounds'] as const
const EMPTY: CoachingFile = { notes: [], packages: [], assessments: [], drills: [], logs: [], needsUpdate: false }

export function CoachStudent() {
  const { id = '' } = useParams()
  const { api, reason } = useCoachApi()
  const { students, file, student } = useStudent(api, id)
  const canWrite = useOnline() || !!api?.sample
  const nav = useNavigate()
  const [tab, setTab] = useTab(COACH_TABS, 'overview')
  const [form, setForm] = useState<NoteDraft | null>(null)
  const [pkgForm, setPkgForm] = useState<PackageDraft | null>(null)
  const [drillForm, setDrillForm] = useState<DrillDraft | null>(null)
  const [assessForm, setAssessForm] = useState<AssessmentDraft | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [bench] = useSgBench()
  useEffect(() => {
    if (api && !api.sample) markSeen(api.userId, { student: id })
  }, [api, id, students.data, file.data])

  if (!api) return <NeedsApi reason={reason}>{null}</NeedsApi>
  if (students.data === undefined) return students.loading ? <Spinner /> : <Saved at={null} error={students.error} onRetry={students.reload} />
  if (!student)
    return (
      <>
        {back('/coaching', 'Coaching')}
        <EmptyState icon={<Users className="size-5" />} title="Student not found" body="This student is not sharing with you any more." />
      </>
    )

  const f = file.data ?? EMPTY
  const a = analyse(student.rounds, { range: '10', holes: 'all', course: 'all' }, bench)
  const finished = analyse(student.rounds, { range: 'all', holes: 'all', course: 'all' }).points.reverse()
  const shown = showAll ? finished : finished.slice(0, 8)
  const lessons = lessonsOnly(f.notes)
  const comments = f.notes.filter(n => n.kind === 'comment')
  const nums = lessonNumbers(f.notes)
  const done = doneLessons(f.notes)
  const pending = pendingReview(f.logs)
  const active = f.drills.filter(d => !d.done)
  const finishedDrills = f.drills.filter(d => d.done)
  const pkgs = f.packages
  const current = pkgs.filter(p => packageState(p, f.notes).state === 'active')
  const cons = consistency(f.drills, f.logs)
  const pair = assessmentPair(f.assessments)
  const skillCh = pair.latest ? (avgScore(pair.latest) ?? 0) - (avgScore(pair.first) ?? 0) : null
  const sc = scoringChange(student.rounds)
  const reload = () => file.reload()
  const need = <T,>(fn: () => Promise<T>) => async () => {
    await fn()
    reload()
  }

  const saveLesson = async (d: NoteDraft) => {
    const id = d.id ?? crypto.randomUUID()
    const isNew = !d.id
    await api.saveNote({ ...d, id })
    setForm(null)
    reload()
    // After a finished lesson, go straight on to its practice.
    if (isNew && d.kind === 'lesson' && d.status === 'done' && confirm('Lesson saved. Assign practice drills from this lesson now?')) {
      setDrillForm(blankDrill(student.id, id))
      setTab('practice')
    }
  }
  const delNote = async (n: CoachNote) => {
    if (!confirm(`Delete “${n.title || 'this comment'}”? The student will no longer see it.`)) return
    await api.deleteNote(n.id)
    for (const v of [n.videoBefore, n.videoAfter]) await api.removeMedia(v).catch(() => {})
    reload()
  }
  const pause = async () => {
    if (!confirm(`Pause ${student.name}? They lose access to your coaching and you stop seeing their rounds and practice until you reactivate them.`)) return
    await api.setClientStatus(student.id, 'suspended')
    students.reload()
    nav('/coaching')
  }
  const remove = async () => {
    if (!confirm(`Remove ${student.name}? You will no longer see their rounds or practice. They keep your lessons and drills.`)) return
    await api.removeStudent(student.id)
    students.reload()
    nav('/coaching')
  }
  const blankPkg = (): PackageDraft => ({ studentId: student.id, name: PACKAGE_PRESETS[1].name, sessions: PACKAGE_PRESETS[1].sessions, startDate: today(), expiresOn: addMonths(today(), PACKAGE_PRESETS[1].months), focus: '', closed: false })

  return (
    <>
      {api.sample && <SampleBanner />}
      <PageHeader
        back={back('/coaching', 'Coaching')}
        title={student.name}
        subtitle={[student.handicap != null ? `Handicap ${formatHandicap(student.handicap)}` : null, student.homeClub || null, `sharing since ${shortDate(student.linkedAt)}`].filter(Boolean).join(' · ')}
      />
      <Saved at={students.savedAt ?? file.savedAt} error={students.error ?? file.error} onRetry={() => (students.reload(), file.reload())} />
      {f.needsUpdate && <UpdateNeeded />}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[{ id: 'overview', label: 'Overview' }, { id: 'lessons', label: 'Lessons' }, { id: 'practice', label: 'Practice' }, { id: 'assess', label: 'Assess' }, { id: 'timeline', label: 'Timeline' }, { id: 'rounds', label: 'Rounds' }]}
        counts={{ practice: pending.length }}
      />

      {tab === 'overview' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <ButtonLink to={`/coaching/students/${student.id}/progress`} variant="primary" className="!px-2 text-sm">
              <TrendingUp className="size-4" aria-hidden /> Progress report
            </ButtonLink>
            <ButtonLink to={`/coaching/students/${student.id}/report`} className="!px-2 text-sm">
              <FileText className="size-4" aria-hidden /> Performance report
            </ButtonLink>
          </div>
          {current.map(p => (
            <div key={p.id} className="mt-3">
              <PackageCard pkg={p} notes={f.notes} />
            </div>
          ))}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Stat label="Lessons done" value={done.length} hint={upcoming(f.notes)[0] ? `next ${shortDay(upcoming(f.notes)[0].date)}` : 'none booked'} />
            <Stat label="To review" value={pending.length} hint={`${f.logs.length} sessions logged`} />
            <Stat label="Consistency" value={cons != null ? `${cons}%` : '–'} hint="practice targets, 4 weeks" />
            <Stat label="Skills" value={avgScore(pair.latest ?? pair.first) ?? '–'} hint={skillCh != null ? <Change value={skillCh} unit=" since start" /> : pair.first ? 'average /10' : 'not assessed'} />
          </div>
          {(pair.first || sc) && (
            <Card className="mt-3">
              <h3 className="mb-3 font-semibold text-white">Performance comparison</h3>
              {pair.first && <SkillCompare list={f.assessments} />}
              {sc && (
                <p className="mt-3 flex justify-between gap-3 border-t border-white/[0.06] pt-3 text-sm">
                  <span className="text-silver-300">Score to par{sc.mixed ? ' (per 18)' : ''}, first 5 → last 5 rounds</span>
                  <span className="tabular shrink-0 text-white">{sc.first.toFixed(1)} → {sc.latest.toFixed(1)} <Change value={-sc.better} better="down" /></span>
                </p>
              )}
            </Card>
          )}
          <SectionTitle>Last {a.points.length || 10} finished rounds</SectionTitle>
          <StatsGrid stats={a.stats} handicap={student.handicap} handicapHint={student.handicap == null ? 'Not set by student' : 'From their profile'} />
          {a.points.length > 1 && (
            <div className="mt-3">
              <TrendChart
                title={a.mixed ? 'Score to par, per 18 holes' : 'Score to par'}
                note={a.mixed ? '9-hole rounds are doubled so they compare with 18.' : 'Lower is better.'}
                points={a.points.map(r => ({ key: r.id, y: a.mixed ? r.toPar18 : r.toPar, label: new Date(r.playedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), tip: `${shortDate(r.playedAt)} · ${r.courseName} · ${r.strokes}` }))}
                format={v => (Number(v.toFixed(a.mixed ? 1 : 0)) === 0 ? 'E' : v > 0 ? `+${v.toFixed(a.mixed ? 1 : 0)}` : v.toFixed(a.mixed ? 1 : 0)).replace(/\.0$/, '')}
                average={a.points.reduce((q, r) => q + (a.mixed ? r.toPar18 : r.toPar), 0) / a.points.length}
                column="To par"
              />
            </div>
          )}
          {a.sg.avg18 && (
            <Card className="mt-3">
              <h3 className="font-semibold text-white">Strokes gained, per 18 holes</h3>
              <SgBenchSwitch className="my-3" />
              <p className="mb-3 mt-0.5 text-xs text-silver-500">
                From {a.sg.holes} hole{a.sg.holes === 1 ? '' : 's'} the student entered shot by shot. {benchNote(bench)}
              </p>
              <SgBars split={a.sg.avg18} label="Strokes gained per 18 holes" />
              <SgScale />
            </Card>
          )}
          <StudentFocus rounds={student.rounds} bench={bench} />
          <SectionTitle>Student</SectionTitle>
          {!api.sample && (
            <Button variant="secondary" className="mb-2 w-full" onClick={pause} disabled={!canWrite}>
              <Pause className="size-4" aria-hidden /> Pause {student.name}
            </Button>
          )}
          <Button variant="danger" className="w-full" onClick={remove} disabled={!canWrite}>
            <UserMinus className="size-4" aria-hidden /> Remove {student.name}
          </Button>
        </>
      )}

      {tab === 'lessons' && (
        <>
          <SectionTitle action={!pkgForm && <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-silver-200" onClick={() => setPkgForm(blankPkg())}><Plus className="size-3.5" aria-hidden /> Add programme</button>}>
            Programme
          </SectionTitle>
          {pkgForm && (
            <Card className="mb-3">
              <h3 className="mb-3 font-semibold text-white">{pkgForm.id ? 'Edit programme' : 'New programme'}</h3>
              <PackageForm key={pkgForm.id ?? 'new'} draft={pkgForm} disabled={!canWrite} onCancel={() => setPkgForm(null)} onSave={async p => (await api.savePackage(p), setPkgForm(null), reload())} />
            </Card>
          )}
          {pkgs.length === 0 && !pkgForm ? (
            <p className="text-sm text-silver-400">No programme yet. Add a 5-session, 10-session or custom programme to track lessons left and expiry.</p>
          ) : (
            <ul className="space-y-2">
              {pkgs.map(p => (
                <li key={p.id}>
                  <PackageCard pkg={p} notes={f.notes} onEdit={() => setPkgForm({ ...p })} onDelete={() => confirm(`Delete “${p.name}”? Its lessons stay, without a programme.`) && void need(() => api.deletePackage(p.id))()} />
                </li>
              ))}
            </ul>
          )}

          {!api.sample && <Payments userId={api.userId} studentId={student.id} packages={pkgs} />}

          <SectionTitle action={!form && <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-silver-200" onClick={() => setForm(blankNote(student.id))}><Plus className="size-3.5" aria-hidden /> Add lesson</button>}>
            Lessons
          </SectionTitle>
          {form && form.kind === 'lesson' && (
            <Card className="mb-3">
              <h3 className="mb-3 font-semibold text-white">{form.id ? 'Edit lesson' : 'New lesson'}</h3>
              <LessonForm key={form.id ?? 'new'} api={api} draft={form} packages={pkgs} notes={f.notes} onSave={saveLesson} onCancel={() => setForm(null)} disabled={!canWrite} />
            </Card>
          )}
          {lessons.length === 0 && !form ? (
            <EmptyState icon={<ClipboardList className="size-5" />} title="No lessons yet" body="Book a lesson, or write up one you gave: skills, observations, swing analysis, corrections and next objectives." action={<Button variant="primary" onClick={() => setForm(blankNote(student.id))}>Add lesson</Button>} />
          ) : (
            <ul className="space-y-2">
              {lessons.map(n => (
                <LessonCard
                  key={n.id}
                  n={n}
                  number={nums.get(n.id)}
                  api={api}
                  pkg={pkgs.find(p => p.id === n.packageId)}
                  drills={f.drills.filter(d => d.lessonId === n.id)}
                  onEdit={() => setForm({ ...n })}
                  onDelete={() => delNote(n)}
                  onAssign={() => (setDrillForm(blankDrill(student.id, n.id)), setTab('practice'))}
                />
              ))}
            </ul>
          )}
          {!canWrite && <p className="mt-3 text-xs text-warn">You’re offline. Changes can be saved when you’re back online.</p>}
        </>
      )}

      {tab === 'practice' && (
        <>
          <SectionTitle action={!drillForm && <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-silver-200" onClick={() => setDrillForm(blankDrill(student.id, done[0]?.id ?? null))}><Plus className="size-3.5" aria-hidden /> Assign drill</button>}>
            Practice plan
          </SectionTitle>
          {drillForm && (
            <Card className="mb-3">
              <h3 className="mb-3 font-semibold text-white">{drillForm.id ? 'Edit drill' : 'Assign a drill'}</h3>
              <DrillForm key={drillForm.id ?? 'new' + drillForm.lessonId} api={api} draft={drillForm} lessons={lessons} disabled={!canWrite} onCancel={() => setDrillForm(null)} onSave={async d => (await api.saveDrill(d), setDrillForm(null), reload())} />
            </Card>
          )}
          {active.length === 0 && !drillForm ? (
            <EmptyState icon={<Dumbbell className="size-5" />} title="No drills assigned" body="Assign drills after each lesson, with a weekly target and a score to beat. The student logs each session and you review it here." action={<Button variant="primary" onClick={() => setDrillForm(blankDrill(student.id, done[0]?.id ?? null))}>Assign drill</Button>} />
          ) : (
            <ul className="space-y-3">
              {active.map(d => (
                <DrillCard
                  key={d.id}
                  drill={d}
                  logs={f.logs}
                  api={api}
                  mode="coach"
                  canWrite={canWrite}
                  onChanged={reload}
                  lesson={f.notes.find(n => n.id === d.lessonId)}
                  onEdit={() => setDrillForm({ ...d })}
                  onDelete={() => confirm(`Delete “${d.title}” and its practice log?`) && void need(() => api.deleteDrill(d.id))()}
                  onToggleDone={need(() => api.saveDrill({ ...d, done: true }))}
                />
              ))}
            </ul>
          )}
          {finishedDrills.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer list-none text-sm font-semibold text-silver-300">Finished drills ({finishedDrills.length})</summary>
              <ul className="mt-3 space-y-3">
                {finishedDrills.map(d => (
                  <DrillCard key={d.id} drill={d} logs={f.logs} api={api} mode="coach" canWrite={canWrite} onChanged={reload} onDelete={() => confirm(`Delete “${d.title}” and its practice log?`) && void need(() => api.deleteDrill(d.id))()} onToggleDone={need(() => api.saveDrill({ ...d, done: false }))} />
                ))}
              </ul>
            </details>
          )}
          {f.drills.length > 0 && (
            <Card className="mt-4">
              <h3 className="mb-1 font-semibold text-white">Practice consistency</h3>
              <p className="mb-3 text-xs text-silver-500">{cons != null ? `${cons}% of weekly targets met over the last 4 weeks.` : 'No weekly targets yet.'}</p>
              <WeeklyBars rows={weeklyPractice(f.drills, f.logs)} />
            </Card>
          )}
        </>
      )}

      {tab === 'assess' && (
        <>
          <SectionTitle
            action={!assessForm && (
              <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-silver-200" onClick={() => setAssessForm(blankAssessment(student.id, f.assessments.length ? 'progress' : 'initial', f.assessments[0], student.handicap))}>
                <Plus className="size-3.5" aria-hidden /> New assessment
              </button>
            )}
          >
            Assessments
          </SectionTitle>
          {assessForm && (
            <Card className="mb-3">
              <h3 className="mb-3 font-semibold text-white">{assessForm.id ? 'Edit assessment' : f.assessments.length ? 'Progress assessment' : 'Initial assessment'}</h3>
              <AssessmentForm key={assessForm.id ?? 'new'} draft={assessForm} disabled={!canWrite} onCancel={() => setAssessForm(null)} onSave={async x => (await api.saveAssessment(x), setAssessForm(null), reload())} />
            </Card>
          )}
          {f.assessments.length === 0 && !assessForm ? (
            <EmptyState icon={<GraduationCap className="size-5" />} title="No assessment yet" body="Start with an initial assessment: score each skill from 1 to 10 and note strengths and areas to improve. Later assessments show the improvement." action={<Button variant="primary" onClick={() => setAssessForm(blankAssessment(student.id, 'initial', undefined, student.handicap))}>Initial assessment</Button>} />
          ) : (
            <>
              {f.assessments.length > 0 && (
                <Card className="mb-3">
                  <h3 className="mb-3 font-semibold text-white">Skill improvement</h3>
                  <SkillCompare list={f.assessments} />
                </Card>
              )}
              <ul className="space-y-2">
                {f.assessments.map(x => (
                  <AssessmentCard key={x.id} a={x} onEdit={() => setAssessForm({ ...x })} onDelete={() => confirm('Delete this assessment?') && void need(() => api.deleteAssessment(x.id))()} />
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {tab === 'timeline' && (
        <>
          <SectionTitle>Development timeline</SectionTitle>
          <Timeline items={timeline(f, student.id)} />
        </>
      )}

      {tab === 'rounds' && (
        <>
          <SectionTitle>Rounds</SectionTitle>
          {finished.length === 0 ? (
            <EmptyState icon={<FileText className="size-5" />} title="No finished rounds yet" body="Rounds appear here after the student finishes them and their phone syncs." />
          ) : (
            <ul className="space-y-2">
              {shown.map(p => {
                const r = student.rounds.find(x => x.id === p.id)!
                const t = roundTotals(r)
                const rc = comments.filter(c => c.roundId === r.id)
                return (
                  <Card as="li" key={r.id} className="!p-0">
                    <details>
                      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5">
                        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink-800 text-lg font-bold text-white tabular">{t.strokes}</span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-semibold text-white">{r.courseName}</span>
                            {rc.length > 0 && <Badge>{rc.length} comment{rc.length === 1 ? '' : 's'}</Badge>}
                          </span>
                          <span className="block text-xs text-silver-400">
                            {shortDate(r.playedAt)} · {r.holesCount} holes{t.putts != null ? ` · ${t.putts} putts` : ''}
                          </span>
                        </span>
                        <span className="tabular text-sm font-semibold text-silver-200">{fmt.toPar(t.toPar)}</span>
                      </summary>
                      <div className="border-t border-white/[0.06] px-4 py-3">
                        <NineTable holes={r.holes.slice(0, 9)} label="Out" />
                        {r.holes.length > 9 && (
                          <div className="mt-3">
                            <NineTable holes={r.holes.slice(9)} label="In" />
                          </div>
                        )}
                        <InsightList className="mt-4" items={roundInsights(r, student.rounds)} />
                        {r.notes && (
                          <div className="mt-4 rounded-xl bg-ink-800 px-3.5 py-3">
                            <div className="text-xs font-medium text-silver-400">The player's notes</div>
                            <p className="mt-0.5 whitespace-pre-wrap text-sm text-silver-200">{r.notes}</p>
                          </div>
                        )}
                        {p.sgHoles > 0 && <RoundSgLine round={r} bench={bench} />}
                        {r.holes.some(h => shotsOf(h).length) && (
                          <ButtonLink to={`/coaching/students/${student.id}/rounds/${r.id}/shots`} className="mt-3 w-full"><Play className="size-4" aria-hidden /> Replay shot by shot</ButtonLink>
                        )}
                        {rc.length > 0 && (
                          <div className="mt-3">
                            <NoteList notes={rc} onDelete={delNote} />
                          </div>
                        )}
                        <div className="mt-3">
                          {form && form.kind === 'comment' && form.roundId === r.id ? (
                            <NoteForm draft={form} onSave={async d => (await api.saveNote(d), setForm(null), reload())} onCancel={() => setForm(null)} disabled={!canWrite} />
                          ) : (
                            <Button className="w-full" onClick={() => setForm(blankNote(student.id, 'comment', r.id))}>
                              <MessageSquare className="size-4" aria-hidden /> Comment on this round
                            </Button>
                          )}
                        </div>
                      </div>
                    </details>
                  </Card>
                )
              })}
            </ul>
          )}
          {finished.length > shown.length && (
            <Button className="mt-2 w-full" onClick={() => setShowAll(true)}>
              Show all {finished.length} rounds
            </Button>
          )}
        </>
      )}
    </>
  )
}

/* -------------------------- progress report -------------------------- */

/** Coach: one student's progress report. */
export function CoachProgress() {
  const { id = '' } = useParams()
  const { api, reason } = useCoachApi()
  const { students, file, student } = useStudent(api, id)
  const profile = useProfile()
  if (!api) return <NeedsApi reason={reason}>{null}</NeedsApi>
  if (students.data === undefined || (file.data === undefined && file.loading)) return <Spinner />
  if (!student) return <EmptyState icon={<Users className="size-5" />} title="Student not found" body="This student is not sharing with you any more." />
  return (
    <>
      {api.sample && <div className="no-print"><SampleBanner /></div>}
      {back(`/coaching/students/${student.id}`, student.name)}
      <ProgressReport
        studentId={student.id}
        name={student.name}
        handicap={student.handicap}
        homeClub={student.homeClub}
        since={student.linkedAt}
        rounds={student.rounds}
        file={file.data ?? EMPTY}
        coachName={api.sample ? 'You (sample)' : profile.fullName || 'Coach'}
      />
    </>
  )
}

/** Student: their own progress report. */
export function MyProgress() {
  const { api, reason } = useCoachApi()
  const file = useRemote(api && !api.sample ? `${api.userId}.myFile` : null, () => api!.myFile())
  const profile = useProfile()
  const rounds = useRounds()
  if (!api || api.sample) return <NeedsApi reason={api?.sample ? 'no-cloud' : reason}>{null}</NeedsApi>
  if (file.data === undefined) return file.loading ? <Spinner /> : <Saved at={null} error={file.error} onRetry={file.reload} />
  const coaches = [...new Set(file.data.notes.map(n => n.coachName).filter(Boolean))].join(', ')
  return (
    <>
      {back('/coaching?tab=progress', 'Coaching')}
      <ProgressReport studentId={api.userId} name={profile.fullName || 'Me'} handicap={profile.handicap ?? null} homeClub={profile.homeClub ?? ''} since={null} rounds={rounds ?? []} file={file.data} coachName={coaches || 'Coach'} />
    </>
  )
}

/* ------------------------------ reports ------------------------------ */

export function CoachReport() {
  const { id = '' } = useParams()
  const { api, reason } = useCoachApi()
  const { students, file, student } = useStudent(api, id)
  const profile = useProfile()
  const [range, setRange] = useState<RangeKey>('10')
  if (!api) return <NeedsApi reason={reason}>{null}</NeedsApi>
  if (students.data === undefined) return students.loading ? <Spinner /> : <Saved at={null} error={students.error} onRetry={students.reload} />
  if (!student) return <EmptyState icon={<Users className="size-5" />} title="Student not found" body="This student is not sharing with you any more." />
  return (
    <>
      {api.sample && <div className="no-print"><SampleBanner /></div>}
      {back(`/coaching/students/${student.id}`, student.name)}
      <ReportView
        name={student.name}
        handicap={student.handicap}
        homeClub={student.homeClub}
        rounds={student.rounds}
        units={profile.units}
        notes={file.data?.notes}
        coachName={api.sample ? undefined : profile.fullName || undefined}
        range={range}
        onRange={setRange}
      />
    </>
  )
}


/** What to work on with this student, from the shots in their last ten rounds with any. */
function StudentFocus({ rounds, bench }: { rounds: Student['rounds']; bench: Bench }) {
  const { units } = useProfile()
  const list = useMemo(() => {
    const used = rounds.filter(r => r.holes.some(h => shotsOf(h).length)).sort((x, y) => y.playedAt.localeCompare(x.playedAt)).slice(0, 10)
    return focusList(collect(used, bench), units).filter(x => x.per18 <= -0.1).slice(0, 3)
  }, [rounds, bench, units])
  if (!list.length) return null
  return (
    <>
      <SectionTitle>Where the strokes go</SectionTitle>
      <ol className="space-y-2">
        {list.map((f, i) => <FocusCard key={f.id} f={f} place={i + 1} />)}
      </ol>
    </>
  )
}

/** Coach: a student's round, shot by shot, with a comment on the hole being looked at. */
export function CoachRoundShots() {
  const { id = '', rid = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const { api, reason } = useCoachApi()
  const { students, file, student } = useStudent(api, id)
  const { units } = useProfile()
  const [bench] = useSgBench()
  const courses = useCourses()
  const canWrite = useOnline() || !!api?.sample
  const [form, setForm] = useState<NoteDraft | null>(null)
  if (!api) return <NeedsApi reason={reason}>{null}</NeedsApi>
  if (students.data === undefined || !courses) return <Spinner />
  const round = student?.rounds.find(r => r.id === rid)
  const up = back(`/coaching/students/${id}?tab=rounds`, student?.name ?? 'Student')
  if (!student || !round) return <>{up}<EmptyState icon={<FileText className="size-5" />} title="Round not found" body="It may have been deleted, or the student stopped sharing with you." /></>
  const hole = loggedHole(round.holes, (Number(params.get('hole')) || 1) - 1)
  // The coach may have the same course saved: then its greens and bunkers are drawn too.
  const course = courses.find(c => c.id === round.courseId) ?? courses.find(c => c.name === round.courseName && c.loops.length > 0)
  const mine = (file.data ?? EMPTY).notes.filter(n => n.kind === 'comment' && n.roundId === round.id)
  return (
    <>
      {api.sample && <SampleBanner />}
      <PageHeader title="Shot by shot" subtitle={`${student.name} · ${round.courseName} · ${shortDate(round.playedAt)}`} back={up} />
      <RoundReplay round={round} course={course} bag={STUDENT_BAG} units={units} bench={bench} hole={hole} onHole={i => (setForm(null), setParams({ hole: String(i + 1) }, { replace: true }))} />
      <div className="mt-3">
        {form ? (
          <Card><NoteForm draft={form} onSave={async d => (await api.saveNote(d), setForm(null), file.reload())} onCancel={() => setForm(null)} disabled={!canWrite} /></Card>
        ) : (
          <Button className="w-full" onClick={() => setForm({ ...blankNote(student.id, 'comment', round.id), body: `Hole ${round.holes[hole].number}: ` })}><MessageSquare className="size-4" aria-hidden /> Comment on this hole</Button>
        )}
      </div>
      {mine.length > 0 && <><SectionTitle>Your comments on this round</SectionTitle><NoteList notes={mine} onDelete={n => void (confirm('Delete this comment? The student will no longer see it.') && api.deleteNote(n.id).then(() => file.reload()))} /></>}
      <SgBenchSwitch className="mt-6" />
    </>
  )
}
const STUDENT_BAG = defaultBag()

function RoundSgLine({ round, bench }: { round: Student['rounds'][number]; bench: Bench }) {
  const sg = roundSg(round, bench)
  return (
    <div className="mt-3 rounded-xl bg-ink-850 px-3 py-2.5 text-sm">
      <div className="flex justify-between">
        <span className="text-silver-300">Strokes gained · {sg.holes} hole{sg.holes === 1 ? '' : 's'} shot by shot</span>
        <b className="tabular text-white">{fmtSg(sg.split.total)}</b>
      </div>
      <div className="tabular mt-1 text-xs text-silver-400">{SG_CATS.map(c => `${c.name} ${fmtSg(sg.split[c.id])}`).join(' · ')}</div>
    </div>
  )
}
