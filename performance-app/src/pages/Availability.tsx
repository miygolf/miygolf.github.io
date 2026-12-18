import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, Plus, Trash2 } from 'lucide-react'
import { useCoachApi, useRemote } from '../hooks/useCoach'
import { useOnline } from '../hooks/useOnline'
import { addWindow, DEFAULT_SETTINGS, deleteWindow, getSettings, listWindows, saveSettings, WEEKDAYS, type BookingSettings } from '../lib/bookings'
import CalendarLink from '../components/coaching/CalendarLink'
import { Button, ButtonLink, Card, EmptyState, Field, inputCls, Notice, PageHeader, SectionTitle, Spinner } from '../components/ui'

const back = (
  <Link to="/coaching/bookings" className="no-print -ml-1 mb-2 inline-flex items-center gap-1 text-sm text-silver-400">
    <ChevronLeft className="size-4" aria-hidden /> Bookings
  </Link>
)
// Monday first reads more naturally in Malaysia.
const ORDER = [1, 2, 3, 4, 5, 6, 0]

export default function Availability() {
  const { api } = useCoachApi()
  const online = useOnline()
  const uid = api?.userId ?? null
  const windows = useRemote(uid && !api?.sample ? `${uid}.windows` : null, () => listWindows(uid!), false)
  const settings = useRemote(uid && !api?.sample ? `${uid}.bookingSettings` : null, () => getSettings(uid!), false)
  const [form, setForm] = useState<BookingSettings>(DEFAULT_SETTINGS)
  useEffect(() => {
    if (settings.data) setForm(settings.data)
  }, [settings.data])
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [day, setDay] = useState(2)
  const [start, setStart] = useState('09:00')
  const [end, setEnd] = useState('12:00')
  const [place, setPlace] = useState('')

  if (!api || api.sample) {
    return (
      <>
        <PageHeader back={back} title="Available times" />
        <Notice>Sign in with your coach account to set your times.</Notice>
      </>
    )
  }
  const run = async (what: () => Promise<void>, done: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await what()
      setMsg({ tone: 'success', text: done })
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }
  const add = async (e: FormEvent) => {
    e.preventDefault()
    await run(() => addWindow({ weekday: day, start, end, location: place }), `Added ${WEEKDAYS[day]} ${start}–${end}.`)
    windows.reload()
  }
  const save = async (e: FormEvent) => {
    e.preventDefault()
    await run(() => saveSettings(api.userId, form), 'Saved. New requests follow these rules straight away.')
    settings.reload()
  }
  const list = windows.data ?? []

  return (
    <>
      <PageHeader back={back} title="Available times" subtitle="Students can only request times inside these windows." />
      {msg && <div className="mb-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}

      <SectionTitle>Weekly windows</SectionTitle>
      {windows.error && <Notice tone="error">{windows.error}</Notice>}
      {windows.data === undefined ? (
        windows.loading ? <Spinner /> : null
      ) : list.length === 0 ? (
        <EmptyState icon={<Plus className="size-5" />} title="No times yet" body="Add a window below, for example Tuesday 09:00–12:00 at your range. Slots are cut from each window using your lesson length." />
      ) : (
        <ul className="space-y-2">
          {ORDER.filter(d => list.some(w => w.weekday === d)).map(d => (
            <Card as="li" key={d} className="!py-3">
              <div className="mb-1 text-sm font-semibold text-white">{WEEKDAYS[d]}</div>
              <ul className="space-y-1.5">
                {list.filter(w => w.weekday === d).map(w => (
                  <li key={w.id} className="flex items-center justify-between gap-2 text-sm text-silver-200">
                    <span>{w.start}–{w.end}{w.location ? ` · ${w.location}` : ''}</span>
                    <button
                      type="button"
                      className="grid size-9 place-items-center rounded-lg text-silver-400 active:bg-white/5"
                      aria-label={`Remove ${WEEKDAYS[d]} ${w.start} to ${w.end}`}
                      disabled={!online || busy}
                      onClick={async () => {
                        await run(() => deleteWindow(w.id), 'Removed. Bookings already made are not changed.')
                        windows.reload()
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </ul>
      )}

      <Card className="mt-3">
        <form onSubmit={add} className="space-y-3">
          <Field label="Day">
            <select className={inputCls} value={day} onChange={e => setDay(Number(e.target.value))}>
              {ORDER.map(d => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From"><input className={inputCls} type="time" value={start} onChange={e => setStart(e.target.value)} required /></Field>
            <Field label="Until"><input className={inputCls} type="time" value={end} onChange={e => setEnd(e.target.value)} required /></Field>
          </div>
          <Field label="Where" hint="Shown to students, for example your range">
            <input className={inputCls} value={place} maxLength={80} onChange={e => setPlace(e.target.value)} placeholder="KWASA Damansara Driving Range" />
          </Field>
          <Button type="submit" variant="primary" className="w-full" disabled={!online || busy}>
            <Plus className="size-4" aria-hidden /> Add this window
          </Button>
        </form>
      </Card>

      <CalendarLink coachId={api.userId} />

      <SectionTitle>Booking rules</SectionTitle>
      {settings.error && <Notice tone="error">{settings.error}</Notice>}
      <Card>
        <form onSubmit={save} className="space-y-3">
          <Field label="Lesson length">
            <select className={inputCls} value={form.lessonMin} onChange={e => setForm({ ...form, lessonMin: Number(e.target.value) })}>
              {[30, 45, 60, 75, 90, 120].map(m => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </Field>
          <Field label="Earliest a student can book" hint="Hours before the lesson">
            <input className={inputCls} type="number" min={0} max={336} value={form.noticeHours} onChange={e => setForm({ ...form, noticeHours: Number(e.target.value) })} inputMode="numeric" />
          </Field>
          <Field label="How far ahead" hint="Days">
            <input className={inputCls} type="number" min={1} max={120} value={form.maxDays} onChange={e => setForm({ ...form, maxDays: Number(e.target.value) })} inputMode="numeric" />
          </Field>
          <Field label="Time zone of your windows">
            <select className={inputCls} value={form.timezone} onChange={e => setForm({ ...form, timezone: e.target.value })}>
              <option value="Asia/Kuala_Lumpur">Malaysia (Kuala Lumpur)</option>
              <option value="Asia/Singapore">Singapore</option>
              <option value="Asia/Jakarta">Jakarta</option>
              <option value="Asia/Bangkok">Bangkok</option>
              <option value="UTC">UTC</option>
            </select>
          </Field>
          <Button type="submit" variant="primary" className="w-full" disabled={!online || busy}>Save rules</Button>
        </form>
      </Card>
      <div className="mt-4"><ButtonLink to="/coaching/bookings" className="w-full">Back to bookings</ButtonLink></div>
    </>
  )
}
