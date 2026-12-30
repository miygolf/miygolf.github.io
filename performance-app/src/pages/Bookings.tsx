import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, CalendarDays, CalendarPlus, Check, ChevronLeft, MapPin, X } from 'lucide-react'
import { useCoachApi, useRemote } from '../hooks/useCoach'
import { usePro } from '../lib/pro'
import { ProWall } from '../components/Pro'
import { useProfile } from '../hooks/useData'
import { useOnline } from '../hooks/useOnline'
import {
  cancelBooking, dayLabel, googleCalendarUrl, hoursUntil, LATE_HOURS, listBookings, localDay, openSlots, requestBooking, respondBooking, timeLabel,
  type Booking, type Slot,
} from '../lib/bookings'
import { refreshCalendarQuietly } from '../lib/calendar'
import type { CoachApi } from '../lib/coach'
import { activePackage, packageState } from '../lib/programme'
import { Badge, Button, ButtonLink, Card, EmptyState, Field, inputCls, Notice, PageHeader, SectionTitle, Spinner } from '../components/ui'

const back = (
  <Link to="/coaching" className="no-print -ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
    <ChevronLeft className="size-4" aria-hidden /> Coaching
  </Link>
)

const statusBadge = (b: Booking, coach = false) => {
  if (b.status === 'requested') return <Badge tone="warn">{coach ? 'Needs your answer' : 'Waiting for coach'}</Badge>
  if (b.status === 'confirmed') return <Badge tone="good">Confirmed</Badge>
  if (b.status === 'declined') return <Badge>Declined</Badge>
  return <Badge>{b.cancelledBy === 'coach' ? 'Cancelled by coach' : 'Cancelled'}{b.lateCancel ? ' (late)' : ''}</Badge>
}

const when = (b: Booking) => `${dayLabel(b.startsAt)} · ${timeLabel(b.startsAt)}–${timeLabel(b.endsAt)}`

function useAction() {
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const run = async (key: string, what: () => Promise<void>, done?: string) => {
    setBusy(key)
    setErr(null)
    setOk(null)
    try {
      await what()
      if (done) setOk(done)
      return true
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(null)
    }
  }
  return { busy, err, ok, run, setErr }
}

export default function Bookings() {
  const { api, reason } = useCoachApi()
  const profile = useProfile()
  const pro = usePro()
  if (!api) {
    return (
      <>
        <PageHeader back={back} title="Bookings" subtitle="Book lessons with your coach." />
        {reason === 'loading' ? <Spinner /> : (
          <Card>
            <p className="text-sm text-silver-300">Sign in to book a lesson or see your bookings.</p>
            <ButtonLink to="/profile" variant="primary" className="mt-3 w-full">Sign in</ButtonLink>
          </Card>
        )}
      </>
    )
  }
  if (api.sample) {
    return (
      <>
        <PageHeader back={back} title="Bookings" />
        <Notice>Bookings are not part of the sample preview. Sign in with a real account to use them.</Notice>
      </>
    )
  }
  const coach = profile.role === 'coach'
  return (
    <>
      <PageHeader back={back} title="Bookings" subtitle={coach ? 'Lesson requests from your students.' : 'Pick a time that suits you. Your coach confirms it.'} />
      {coach && !pro.canCoach ? <ProWall tool="coaching" /> : coach ? <CoachBookings api={api} /> : <StudentBookings api={api} />}
    </>
  )
}

/* ------------------------------ student ------------------------------ */

function StudentBookings({ api }: { api: CoachApi }) {
  const online = useOnline()
  const coaches = useRemote(`${api.userId}.myCoaches`, () => api.myCoaches(), true)
  const bookings = useRemote(`${api.userId}.bookings`, () => listBookings(), true)
  const file = useRemote(`${api.userId}.myFile`, () => api.myFile(), true)
  const approved = (coaches.data ?? []).filter(c => c.status === 'approved')
  const [coachId, setCoachId] = useState<string>('')
  const coach = approved.find(c => c.id === coachId) ?? approved[0]
  const act = useAction()

  const days = useMemo(() => {
    const from = new Date()
    const to = new Date()
    to.setDate(to.getDate() + 20)
    return { from: localDay(from), to: localDay(to) }
  }, [])
  const slots = useRemote<Slot[]>(coach ? `${api.userId}.slots.${coach.id}` : null, async () => {
    await refreshCalendarQuietly(coach!.id)
    return openSlots(coach!.id, days.from, days.to)
  }, false)
  const byDay = useMemo(() => {
    const m = new Map<string, Slot[]>()
    for (const s of slots.data ?? []) {
      const d = localDay(s.startsAt)
      m.set(d, [...(m.get(d) ?? []), s])
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [slots.data])
  const [day, setDay] = useState('')
  const [slot, setSlot] = useState<Slot | null>(null)
  const [note, setNote] = useState('')
  const chosenDay = byDay.find(([d]) => d === day) ?? byDay[0]
  const reloadAll = () => (bookings.reload(), slots.reload())

  const request = async () => {
    if (!coach || !slot) return
    const ok = await act.run('request', () => requestBooking(coach.id, slot, note), `Request sent for ${dayLabel(slot.startsAt)} at ${timeLabel(slot.startsAt)}. ${coach.name} will confirm it.`)
    if (ok) {
      setSlot(null)
      setNote('')
    }
    reloadAll()
  }
  const cancel = async (b: Booking) => {
    const late = b.status === 'confirmed' && hoursUntil(b.startsAt) < LATE_HOURS
    const msg = late
      ? `Cancel this lesson? It starts in under ${LATE_HOURS} hours, so it counts as a late cancellation and your coach may charge for it.`
      : 'Cancel this booking?'
    if (!confirm(msg)) return
    await act.run(b.id, () => cancelBooking(b.id), 'Booking cancelled.')
    reloadAll()
  }

  const mine = bookings.data ?? []
  const upcoming = mine.filter(b => (b.status === 'requested' || b.status === 'confirmed') && new Date(b.endsAt) > new Date()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const history = mine.filter(b => !upcoming.includes(b))

  return (
    <>
      {coaches.data === undefined ? (
        coaches.loading ? <Spinner /> : null
      ) : !coach ? (
        <EmptyState icon={<CalendarClock className="size-5" />} title="Waiting for your coach" body="You can book lessons once your coach has approved your request. Ask them to open Coaching and approve you." action={<ButtonLink to="/coaching" variant="primary">Open Coaching</ButtonLink>} />
      ) : (
        <>
          {approved.length > 1 && (
            <Field label="Coach">
              <select className={inputCls} value={coach.id} onChange={e => (setCoachId(e.target.value), setSlot(null), setDay(''))}>
                {approved.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          )}
          {(() => {
            const f = file.data
            if (!f) return null
            const pkg = activePackage(f.packages, f.notes)
            const st = pkg ? packageState(pkg, f.notes) : null
            return (
              <Card className="mb-1 !py-3">
                {pkg && st ? (
                  <p className="text-sm text-silver-200">
                    <b className="text-white">{pkg.name}</b>: {st.left} lesson{st.left === 1 ? '' : 's'} left
                    {st.planned ? ` (${st.planned} already booked)` : ''}. A confirmed lesson counts against it.
                  </p>
                ) : (
                  <p className="text-sm text-silver-300">You have no running package, so this lesson is pay-per-lesson. Ask your coach about packages.</p>
                )}
              </Card>
            )
          })()}
          <SectionTitle>Book a lesson with {coach.name}</SectionTitle>
          {slots.loading && !slots.data ? <Spinner /> : slots.error ? (
            <Notice tone="error">{slots.error}</Notice>
          ) : byDay.length === 0 ? (
            <EmptyState icon={<CalendarDays className="size-5" />} title="No open times right now" body="Your coach has not opened any times in the next 3 weeks, or they are all taken. Check again later or message your coach." />
          ) : (
            <Card className="space-y-4">
              <div role="tablist" aria-label="Day" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                {byDay.map(([d, list]) => {
                  const on = chosenDay?.[0] === d
                  return (
                    <button
                      key={d}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => (setDay(d), setSlot(null))}
                      className={`shrink-0 rounded-xl border px-3 py-2 text-center text-sm ${on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-900 text-silver-200'}`}
                    >
                      <span className="block font-semibold">{dayLabel(list[0]!.startsAt)}</span>
                      <span className={`block text-[11px] ${on ? 'text-ink-700' : 'text-silver-500'}`}>{list.length} time{list.length === 1 ? '' : 's'}</span>
                    </button>
                  )
                })}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {chosenDay?.[1].map(s => {
                  const on = slot?.startsAt === s.startsAt && slot.location === s.location
                  return (
                    <button
                      key={s.startsAt + s.location}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSlot(s)}
                      className={`rounded-xl border px-2 py-2.5 text-sm font-semibold tabular ${on ? 'border-white bg-white text-ink-950' : 'border-white/10 bg-ink-900 text-white'}`}
                    >
                      {timeLabel(s.startsAt)}
                    </button>
                  )
                })}
              </div>
              {slot && (
                <div className="space-y-3 border-t border-white/[0.07] pt-4">
                  <p className="text-sm text-silver-200">
                    <strong className="text-white">{dayLabel(slot.startsAt)}</strong>, {timeLabel(slot.startsAt)}–{timeLabel(slot.endsAt)}
                    {slot.location && <span className="mt-0.5 flex items-center gap-1 text-silver-400"><MapPin className="size-3.5" aria-hidden /> {slot.location}</span>}
                  </p>
                  <Field label="Note for your coach (optional)">
                    <textarea className={inputCls} rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="What do you want to work on?" />
                  </Field>
                  <Button variant="primary" className="w-full" onClick={request} disabled={!online || act.busy === 'request'}>
                    {act.busy === 'request' ? 'Please wait…' : 'Request this time'}
                  </Button>
                  {!online && <p className="text-xs text-warn">You’re offline. Connect to the internet to book.</p>}
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {(act.err || act.ok) && <div className="mt-3"><Notice tone={act.err ? 'error' : 'success'}>{act.err ?? act.ok}</Notice></div>}

      <SectionTitle>My bookings</SectionTitle>
      {bookings.error && <Notice tone="error">{bookings.error}</Notice>}
      {bookings.data === undefined ? (
        bookings.loading ? <Spinner /> : null
      ) : upcoming.length === 0 ? (
        <p className="text-sm text-silver-400">Nothing booked yet.</p>
      ) : (
        <ul className="space-y-2">
          {upcoming.map(b => (
            <Card as="li" key={b.id} className="!py-3">
              <BookingRow b={b} calTitle={`Golf lesson with ${(coaches.data ?? []).find(c => c.id === b.coachId)?.name ?? 'my coach'}`} actions={<Button variant="danger" className="!h-9 !px-3 text-sm" disabled={!online || act.busy === b.id} onClick={() => cancel(b)}><X className="size-4" aria-hidden /> Cancel</Button>} />
            </Card>
          ))}
        </ul>
      )}
      {history.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-silver-300">Earlier ({history.length})</summary>
          <ul className="mt-2 space-y-2">
            {history.slice(0, 30).map(b => <Card as="li" key={b.id} className="!py-3"><BookingRow b={b} /></Card>)}
          </ul>
        </details>
      )}
      <p className="mt-4 text-xs text-silver-500">Cancelling a confirmed lesson less than {LATE_HOURS} hours before it starts counts as a late cancellation.</p>
    </>
  )
}

function BookingRow({ b, name, actions, calTitle }: { b: Booking; name?: string; actions?: ReactNode; calTitle?: string }) {
  const asCoach = !!name
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        {name && <div className="truncate font-semibold text-white">{name}</div>}
        <div className={name ? 'text-sm text-silver-200' : 'font-semibold text-white'}>{when(b)}</div>
        {b.location && <div className="mt-0.5 flex items-center gap-1 text-xs text-silver-400"><MapPin className="size-3.5" aria-hidden /> {b.location}</div>}
        <div className="mt-1">{statusBadge(b, asCoach)}</div>
        {calTitle && b.status === 'confirmed' && new Date(b.endsAt) > new Date() && (
          <a href={googleCalendarUrl(b, calTitle, `Booked in NGShot. ngshot-booking:${b.id}`)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-good underline underline-offset-2">
            <CalendarPlus className="size-4" aria-hidden /> Add to Google Calendar
          </a>
        )}
        {b.studentNote && <p className="mt-1.5 text-xs text-silver-300">“{b.studentNote}”</p>}
        {b.coachNote && <p className="mt-1.5 text-xs text-silver-400">Coach: {b.coachNote}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-col gap-2">{actions}</div>}
    </div>
  )
}

/* ------------------------------- coach ------------------------------- */

function CoachBookings({ api }: { api: CoachApi }) {
  const online = useOnline()
  const bookings = useRemote(`${api.userId}.bookings`, () => listBookings(), true)
  const clients = useRemote(`${api.userId}.clients`, () => api.clients(), true)
  const act = useAction()
  useEffect(() => {
    void refreshCalendarQuietly(api.userId) // pick up new Google Calendar events before the coach answers requests
  }, [api.userId])
  const name = (id: string) => clients.data?.find(c => c.id === id)?.name ?? 'Student'
  const all = bookings.data ?? []
  const requests = all.filter(b => b.status === 'requested' && new Date(b.endsAt) > new Date()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const upcoming = all.filter(b => b.status === 'confirmed' && new Date(b.endsAt) > new Date()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const history = all.filter(b => !requests.includes(b) && !upcoming.includes(b))

  const confirmIt = async (b: Booking) => {
    await act.run(b.id, () => respondBooking(b.id, 'confirm'), `Confirmed ${name(b.studentId)} on ${dayLabel(b.startsAt)} at ${timeLabel(b.startsAt)}. It is in your lessons.`)
    bookings.reload()
  }
  const decline = async (b: Booking) => {
    const reason = prompt(`Decline ${name(b.studentId)}? You can add a reason for them (optional).`)
    if (reason === null) return
    await act.run(b.id, () => respondBooking(b.id, 'decline', reason), 'Declined.')
    bookings.reload()
  }
  const cancel = async (b: Booking) => {
    const reason = prompt(`Cancel the lesson with ${name(b.studentId)} on ${dayLabel(b.startsAt)}? Add a reason for them (optional).`)
    if (reason === null) return
    await act.run(b.id, () => cancelBooking(b.id, reason), 'Lesson cancelled.')
    bookings.reload()
  }

  return (
    <>
      <ButtonLink to="/coaching/availability" className="w-full">
        <CalendarClock className="size-4" aria-hidden /> My available times
      </ButtonLink>
      {(act.err || act.ok) && <div className="mt-3"><Notice tone={act.err ? 'error' : 'success'}>{act.err ?? act.ok}</Notice></div>}
      {bookings.error && <div className="mt-3"><Notice tone="error">{bookings.error}</Notice></div>}

      <SectionTitle>Requests ({requests.length})</SectionTitle>
      {bookings.data === undefined ? (
        bookings.loading ? <Spinner /> : null
      ) : requests.length === 0 ? (
        <p className="text-sm text-silver-400">No requests waiting.</p>
      ) : (
        <ul className="space-y-2">
          {requests.map(b => (
            <Card as="li" key={b.id} className="!py-3">
              <BookingRow
                b={b}
                name={name(b.studentId)}
                actions={
                  <>
                    <Button variant="primary" className="!h-9 !px-3 text-sm" disabled={!online || act.busy === b.id} onClick={() => confirmIt(b)}><Check className="size-4" aria-hidden /> Confirm</Button>
                    <Button variant="danger" className="!h-9 !px-3 text-sm" disabled={!online || act.busy === b.id} onClick={() => decline(b)}><X className="size-4" aria-hidden /> Decline</Button>
                  </>
                }
              />
            </Card>
          ))}
        </ul>
      )}

      <SectionTitle>Confirmed lessons ({upcoming.length})</SectionTitle>
      {upcoming.length === 0 ? (
        <p className="text-sm text-silver-400">Nothing confirmed yet.</p>
      ) : (
        <ul className="space-y-2">
          {upcoming.map(b => (
            <Card as="li" key={b.id} className="!py-3">
              <BookingRow b={b} name={name(b.studentId)} calTitle={`Golf lesson: ${name(b.studentId)}`} actions={<Button variant="danger" className="!h-9 !px-3 text-sm" disabled={!online || act.busy === b.id} onClick={() => cancel(b)}><X className="size-4" aria-hidden /> Cancel</Button>} />
            </Card>
          ))}
        </ul>
      )}
      {history.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-silver-300">Earlier ({history.length})</summary>
          <ul className="mt-2 space-y-2">
            {history.slice(0, 40).map(b => <Card as="li" key={b.id} className="!py-3"><BookingRow b={b} name={name(b.studentId)} /></Card>)}
          </ul>
        </details>
      )}
    </>
  )
}

