import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, ClipboardList, Copy, FileText, KeyRound, MessageSquare, Pencil, Plus, RefreshCw, Share2, Trash2, UserMinus, Users } from 'lucide-react'
import { setSample, useCoachApi, useRemote } from '../hooks/useCoach'
import { markSeen, notesSeenAt, useNotices } from '../lib/notices'
import { useProfile } from '../hooks/useData'
import { useOnline } from '../hooks/useOnline'
import { analyse, improvement, type RangeKey } from '../lib/analytics'
import { resetSampleCoach, today, type CoachApi, type CoachNote, type NoteDraft, type Student } from '../lib/coach'
import { fmt, formatHandicap, roundTotals } from '../lib/stats'
import { shortDate } from '../components/RoundList'
import StatsGrid from '../components/StatsGrid'
import TrendChart from '../components/TrendChart'
import ReportView from '../components/ReportView'
import SgBars, { SgBenchSwitch, SgScale } from '../components/SgBars'
import { benchNote, fmtSg, roundSg, SG_CATS, type Bench } from '../lib/sg'
import { useSgBench } from '../hooks/useSgBench'
import { NineTable } from '../components/ScoreTable'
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
              'The coach gets a 6-letter coach code in this screen.',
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
      {coach && <CoachSide api={api} />}
      {!api.sample && <StudentSide api={api} fold={coach} />}
      {!coach && (
        <p className="mt-6 text-xs text-silver-500">
          Are you a coach? Choose “Coach” under <Link to="/profile" className="font-semibold text-silver-300 underline">Profile</Link> to get a coach code.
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
  const text = (c: string) => `My PinOrbit coach code is ${c}. In the PinOrbit app (https://miygolf.github.io/performance/), open Coaching and type it in to share your rounds with me.`
  const share = async (c: string) => {
    if (navigator.share) return void navigator.share({ title: 'PinOrbit coach code', text: text(c) }).catch(() => {})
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

function CoachSide({ api }: { api: CoachApi }) {
  const students = useRemote(`${api.userId}.students`, () => api.students(), !api.sample)
  const { perStudent } = useNotices()
  useEffect(() => {
    if (!api.sample) markSeen(api.userId, { links: true })
  }, [api])
  return (
    <>
      <CoachCode api={api} />
      <SectionTitle
        action={
          <button type="button" onClick={students.reload} className="inline-flex items-center gap-1 text-xs font-semibold text-silver-300" aria-label="Refresh students">
            <RefreshCw className={`size-3.5 ${students.loading ? 'animate-spin' : ''}`} aria-hidden /> Refresh
          </button>
        }
      >
        My students
      </SectionTitle>
      <Saved at={students.savedAt} error={students.error} onRetry={students.reload} />
      {students.data === undefined ? (
        students.loading ? <Spinner /> : null
      ) : students.data.length === 0 ? (
        <EmptyState icon={<Users className="size-5" />} title="No students yet" body="Give students your coach code. When they type it in Coaching on their phone, they appear here." />
      ) : (
        <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-ink-900">
          {students.data.map(s => {
            const { a, ch, last, finished } = studentLine(s)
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
      {students.data && students.data.length > 0 && !api.sample && (
        <p className="mt-2 text-xs text-silver-500">Scoring average of each student’s last 5 finished rounds. Rounds appear after the student’s phone syncs.</p>
      )}
    </>
  )
}

/* --------------------------- student side --------------------------- */

function StudentSide({ api, fold }: { api: CoachApi; fold?: boolean }) {
  const coaches = useRemote(`${api.userId}.myCoaches`, () => api.myCoaches())
  const notes = useRemote(`${api.userId}.myNotes`, () => api.myNotes())
  const canWrite = useCanWrite(api)
  // Lessons newer than the last visit get a "New" tag; this visit then counts as seen.
  const [seenBefore] = useState(() => (api.sample ? '' : notesSeenAt(api.userId)))
  useEffect(() => {
    if (!api.sample) markSeen(api.userId, { notes: true })
  }, [api, notes.data])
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
      setMsg({ tone: 'success', text: `You’re now sharing your rounds with ${c.name}.` })
      coaches.reload()
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }
  const stop = async (id: string, name: string) => {
    if (!confirm(`Stop sharing with ${name}? They will no longer see your rounds. You keep their lessons.`)) return
    try {
      await api.stopSharing(id)
      coaches.reload()
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <>
      <SectionTitle>My coach</SectionTitle>
      <Saved at={coaches.savedAt} error={coaches.error} onRetry={coaches.reload} />
      {coaches.data && coaches.data.length > 0 && (
        <ul className="mb-3 space-y-2">
          {coaches.data.map(c => (
            <Card as="li" key={c.id} className="flex items-center justify-between gap-3 !py-3">
              <div className="min-w-0">
                <div className="truncate font-semibold text-white">{c.name}</div>
                <div className="text-xs text-silver-400">Sharing since {shortDate(c.linkedAt)}</div>
              </div>
              <Button variant="danger" className="!h-10 shrink-0 !px-3 text-sm" onClick={() => stop(c.id, c.name)} disabled={!canWrite}>
                <UserMinus className="size-4" aria-hidden /> Stop sharing
              </Button>
            </Card>
          ))}
        </ul>
      )}
      {(() => {
        const card = (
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
              Your coach will see your profile (name, handicap, home club, clubs) and all the rounds and shots your phone syncs. You can stop sharing at any time.
            </p>
            <Button type="submit" variant="primary" className="w-full" disabled={busy || code.length !== 6 || !canWrite}>
              {busy ? 'Please wait…' : 'Share my rounds with this coach'}
            </Button>
            {!canWrite && <p className="text-xs text-warn">You’re offline. Connect to the internet to add a coach.</p>}
          </form>
        </Card>
        )
        const linked = !!coaches.data && coaches.data.length > 0
        return linked || fold ? (
          <details className="group">
            <summary className="cursor-pointer list-none text-sm font-semibold text-silver-300">
              <span className="inline-flex items-center gap-1">
                <Plus className="size-4" aria-hidden /> {linked ? 'Add another coach' : 'Add a coach of your own'}
              </span>
            </summary>
            <div className="mt-3">{card}</div>
          </details>
        ) : (
          card
        )
      })()}
      {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}

      <SectionTitle>From my coach</SectionTitle>
      <Saved at={notes.savedAt} error={notes.error} onRetry={notes.reload} />
      {notes.data === undefined ? (
        notes.loading ? <Spinner /> : null
      ) : notes.data.length === 0 ? (
        <EmptyState icon={<ClipboardList className="size-5" />} title="No lessons yet" body="Lessons and round comments from your coach will show here." />
      ) : (
        <NoteList notes={notes.data} showCoach linkRounds newSince={seenBefore} />
      )}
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
  const notes = useRemote(api ? `${api.userId}.notes.${id}` : null, () => api!.notesFor(id), !api?.sample)
  return { students, notes, student: students.data?.find(s => s.id === id) }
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

export function CoachStudent() {
  const { id = '' } = useParams()
  const { api, reason } = useCoachApi()
  const { students, notes, student } = useStudent(api, id)
  const canWrite = useOnline() || !!api?.sample
  const nav = useNavigate()
  const [form, setForm] = useState<NoteDraft | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [bench] = useSgBench()
  useEffect(() => {
    if (api && !api.sample) markSeen(api.userId, { student: id })
  }, [api, id, students.data])

  if (!api) return <NeedsApi reason={reason}>{null}</NeedsApi>
  if (students.data === undefined) return students.loading ? <Spinner /> : <Saved at={null} error={students.error} onRetry={students.reload} />
  if (!student)
    return (
      <>
        {back('/coaching', 'Coaching')}
        <EmptyState icon={<Users className="size-5" />} title="Student not found" body="This student is not sharing with you any more." />
      </>
    )

  const a = analyse(student.rounds, { range: '10', holes: 'all', course: 'all' }, bench)
  const finished = analyse(student.rounds, { range: 'all', holes: 'all', course: 'all' }).points.reverse()
  const shown = showAll ? finished : finished.slice(0, 8)
  const lessons = (notes.data ?? []).filter(n => n.kind === 'lesson')
  const comments = (notes.data ?? []).filter(n => n.kind === 'comment')

  const save = async (d: NoteDraft) => {
    await api.saveNote(d)
    setForm(null)
    notes.reload()
  }
  const del = async (n: CoachNote) => {
    if (!confirm(`Delete “${n.title || 'this comment'}”? The student will no longer see it.`)) return
    await api.deleteNote(n.id)
    notes.reload()
  }
  const remove = async () => {
    if (!confirm(`Remove ${student.name}? You will no longer see their rounds. They keep your lessons.`)) return
    await api.removeStudent(student.id)
    students.reload()
    nav('/coaching')
  }
  const blank = (kind: 'lesson' | 'comment', roundId: string | null = null): NoteDraft => ({ studentId: student.id, kind, roundId, date: today(), title: '', body: '', homework: '' })

  return (
    <>
      {api.sample && <SampleBanner />}
      <PageHeader
        back={back('/coaching', 'Coaching')}
        title={student.name}
        subtitle={[student.handicap != null ? `Handicap ${formatHandicap(student.handicap)}` : null, student.homeClub || null, `sharing since ${shortDate(student.linkedAt)}`].filter(Boolean).join(' · ')}
      />
      <Saved at={students.savedAt} error={students.error} onRetry={students.reload} />
      <ButtonLink to={`/coaching/students/${student.id}/report`} className="w-full">
        <FileText className="size-4" aria-hidden /> Performance report
      </ButtonLink>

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

      <SectionTitle
        action={
          !form && (
            <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-silver-200" onClick={() => setForm(blank('lesson'))}>
              <Plus className="size-3.5" aria-hidden /> Add lesson
            </button>
          )
        }
      >
        Lessons
      </SectionTitle>
      <Saved at={notes.savedAt} error={notes.error} onRetry={notes.reload} />
      {form && form.kind === 'lesson' && (
        <Card className="mb-3">
          <h3 className="mb-3 font-semibold text-white">{form.id ? 'Edit lesson' : 'New lesson'}</h3>
          <NoteForm key={form.id ?? 'new'} draft={form} onSave={save} onCancel={() => setForm(null)} disabled={!canWrite} />
        </Card>
      )}
      {lessons.length === 0 && !form ? (
        <EmptyState icon={<ClipboardList className="size-5" />} title="No lessons yet" body="Write what you worked on and what to practise. The student sees it in their app." action={<Button variant="primary" onClick={() => setForm(blank('lesson'))}>Add lesson</Button>} />
      ) : (
        <NoteList notes={lessons} onEdit={n => setForm({ ...n })} onDelete={del} />
      )}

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
                    {p.sgHoles > 0 && <RoundSgLine round={r} bench={bench} />}
                    {rc.length > 0 && (
                      <div className="mt-3">
                        <NoteList notes={rc} onDelete={del} />
                      </div>
                    )}
                    <div className="mt-3">
                      {form && form.kind === 'comment' && form.roundId === r.id ? (
                        <NoteForm draft={form} onSave={save} onCancel={() => setForm(null)} disabled={!canWrite} />
                      ) : (
                        <Button className="w-full" onClick={() => setForm(blank('comment', r.id))}>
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
      {!canWrite && <p className="mt-3 text-xs text-warn">You’re offline. Lessons and comments can be saved when you’re back online.</p>}

      <SectionTitle>Student</SectionTitle>
      <Button variant="danger" className="w-full" onClick={remove} disabled={!canWrite}>
        <UserMinus className="size-4" aria-hidden /> Remove {student.name}
      </Button>
    </>
  )
}

/* ------------------------------ reports ------------------------------ */

export function CoachReport() {
  const { id = '' } = useParams()
  const { api, reason } = useCoachApi()
  const { students, notes, student } = useStudent(api, id)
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
        notes={notes.data}
        coachName={api.sample ? undefined : profile.fullName || undefined}
        range={range}
        onRange={setRange}
      />
    </>
  )
}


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
