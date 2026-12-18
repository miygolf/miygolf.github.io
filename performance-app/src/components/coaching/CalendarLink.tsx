import { useState, type FormEvent } from 'react'
import { CalendarCheck, RefreshCw, Unlink } from 'lucide-react'
import { useRemote } from '../../hooks/useCoach'
import { useOnline } from '../../hooks/useOnline'
import { getCalendarLink, removeCalendarLink, saveCalendarLink, syncCalendar, type SyncResult } from '../../lib/calendar'
import { Button, Card, Field, inputCls, Notice, SectionTitle, Spinner } from '../ui'

const ago = (iso: string | null) => {
  if (!iso) return 'not read yet'
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  return `${Math.round(m / 1440)} days ago`
}

/** Coach: connect a Google Calendar so students cannot book over events that are already in it. */
export default function CalendarLink({ coachId }: { coachId: string }) {
  const online = useOnline()
  const link = useRemote(`${coachId}.calendarLink`, () => getCalendarLink(coachId), false)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)

  const report = (r: SyncResult) => {
    if (r.state === 'synced') setMsg({ tone: 'success', text: r.busy ? `Read your calendar: ${r.busy} busy time${r.busy === 1 ? '' : 's'} in the next 4 months are now blocked for students.` : 'Read your calendar. Nothing busy in the next 4 months.' })
    else if (r.state === 'fresh') setMsg({ tone: 'success', text: 'Already read a moment ago. Try again in a few seconds.' })
    else if (r.state === 'error') setMsg({ tone: 'error', text: r.error ?? 'Could not read the calendar.' })
  }
  const run = async (what: () => Promise<void>) => {
    setBusy(true)
    setMsg(null)
    try {
      await what()
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
      link.reload()
    }
  }
  const connect = (e: FormEvent) => {
    e.preventDefault()
    return run(async () => {
      await saveCalendarLink(coachId, url)
      setUrl('')
      report(await syncCalendar(coachId, true))
    })
  }
  const readNow = () => run(async () => report(await syncCalendar(coachId, true)))
  const disconnect = () => {
    if (!confirm('Disconnect your Google Calendar? Students will be able to book times that are busy in it.')) return
    return run(async () => {
      await removeCalendarLink(coachId)
      setMsg({ tone: 'success', text: 'Disconnected.' })
    })
  }

  const c = link.data
  return (
    <>
      <SectionTitle>Google Calendar</SectionTitle>
      {link.error && <Notice tone="error">{link.error}</Notice>}
      {msg && <div className="mb-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      {link.data === undefined && !link.error ? (
        link.loading ? <Spinner /> : null
      ) : c ? (
        <Card>
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><CalendarCheck className="size-4 text-good" aria-hidden /> Connected</div>
          <p className="mt-1 text-sm text-silver-300">
            Read {ago(c.lastSyncedAt)}. {c.lastSyncedAt ? `${c.busyCount} busy time${c.busyCount === 1 ? '' : 's'} in the next 4 months are blocked for students.` : ''}
          </p>
          {c.lastError && <div className="mt-2"><Notice tone="error">{c.lastError}</Notice></div>}
          <p className="mt-2 text-xs text-silver-400">It is read again when a student or you open Bookings (at most every 5 minutes). Lessons you add from this app do not block themselves.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button onClick={readNow} disabled={!online || busy}><RefreshCw className="size-4" aria-hidden /> Read it now</Button>
            <Button variant="danger" onClick={disconnect} disabled={!online || busy}><Unlink className="size-4" aria-hidden /> Disconnect</Button>
          </div>
        </Card>
      ) : !link.error ? (
        <Card>
          <p className="text-sm text-silver-300">Connect your Google Calendar and students will not be offered times when you already have something on. Only start and end times are kept, never event names.</p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-silver-300">
            <li>Open Google Calendar in your browser (on a phone, choose “Desktop site”).</li>
            <li>Settings → pick your calendar → <b>Integrate calendar</b>.</li>
            <li>Copy <b>Secret address in iCal format</b> and paste it below.</li>
          </ol>
          <form onSubmit={connect} className="mt-3 space-y-3">
            <Field label="Secret address in iCal format" hint="Treat it like a password: anyone with it can read your calendar. Paste it only here.">
              <input className={inputCls} type="url" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" required />
            </Field>
            <Button type="submit" variant="primary" className="w-full" disabled={!online || busy || !url.trim()}>Connect and read my calendar</Button>
          </form>
        </Card>
      ) : null}
    </>
  )
}
