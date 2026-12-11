import { useEffect, useState } from 'react'
import { Bell, BellOff, Send } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useOnline } from '../hooks/useOnline'
import { disablePush, enablePush, pushState, sendTestPush, type PushState } from '../lib/push'
import { Button, Card, Notice } from './ui'

/** Profile: turn phone notifications on or off for this phone. */
export default function NotificationsCard() {
  const { session } = useAuth()
  const online = useOnline()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState<'on' | 'off' | 'test' | null>(null)
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    let live = true
    pushState().then(s => live && setState(s), () => live && setState('unsupported'))
    return () => {
      live = false
    }
  }, [session])

  const run = async (kind: 'on' | 'off' | 'test', fn: () => Promise<string>) => {
    setBusy(kind)
    setMsg(null)
    try {
      setMsg({ tone: 'success', text: await fn() })
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof Error ? e.message : 'Something went wrong. Please try again.' })
    } finally {
      setBusy(null)
      setState(await pushState().catch(() => 'unsupported' as const))
    }
  }

  const what = 'Get a notification when your coach books or writes a lesson, assigns practice or reviews it, or when one of your students logs practice, finishes a round or connects.'
  let content
  if (state === null) content = <p className="text-sm text-silver-400">Checking…</p>
  else if (!session) content = <p className="text-sm text-silver-300">Sign in to get notifications from your coach or your students.</p>
  else if (state === 'ios-install')
    content = (
      <p className="text-sm text-silver-300">
        On iPhone, notifications work once PinOrbit is on your Home Screen. In Safari tap <b className="text-white">Share</b> → <b className="text-white">Add to Home Screen</b>, then open PinOrbit from there and come back here.
      </p>
    )
  else if (state === 'unsupported') content = <p className="text-sm text-silver-300">This browser cannot show notifications. Use Chrome on Android, or Safari on iPhone with the app added to the Home Screen.</p>
  else if (state === 'denied')
    content = (
      <p className="text-sm text-silver-300">
        Notifications are blocked for PinOrbit. To allow them: on Android, Chrome ⋮ → <b className="text-white">Settings → Site settings → Notifications</b>; on iPhone, <b className="text-white">Settings → Notifications → PinOrbit</b>. Then come back here.
      </p>
    )
  else if (state === 'off')
    content = (
      <>
        <p className="text-sm text-silver-300">{what}</p>
        <Button variant="primary" className="w-full" disabled={!!busy || !online} onClick={() => run('on', async () => (await enablePush(), 'Notifications are on for this phone.'))}>
          <Bell className="size-4" aria-hidden /> {busy === 'on' ? 'Turning on…' : 'Turn on notifications'}
        </Button>
        {!online && <p className="text-xs text-silver-500">Needs an internet connection.</p>}
      </>
    )
  else
    content = (
      <>
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <span className="text-silver-400">Status</span>
          <span className="font-medium text-silver-100">On for this phone</span>
        </div>
        <p className="text-sm text-silver-400">{what}</p>
        <div className="grid grid-cols-2 gap-2">
          <Button disabled={!!busy || !online} onClick={() => run('test', async () => { const n = await sendTestPush(); return `Test sent to ${n} phone${n === 1 ? '' : 's'}. It should arrive in a few seconds.` })}>
            <Send className="size-4" aria-hidden /> {busy === 'test' ? 'Sending…' : 'Send a test'}
          </Button>
          <Button disabled={!!busy} onClick={() => run('off', async () => (await disablePush(), 'Notifications are off for this phone.'))}>
            <BellOff className="size-4" aria-hidden /> {busy === 'off' ? 'Turning off…' : 'Turn off'}
          </Button>
        </div>
      </>
    )

  return (
    <Card className="space-y-3">
      {content}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </Card>
  )
}
