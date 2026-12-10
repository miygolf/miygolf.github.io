import { supabase } from './supabase'

/**
 * Phone notifications (Web Push). The phone's push address is saved in
 * Supabase (push_subscriptions); the `notify` Edge Function sends the messages.
 */

export type PushState =
  | 'no-cloud' // no Supabase in this build
  | 'unsupported' // this browser cannot show push notifications
  | 'ios-install' // iPhone/iPad: only works once added to the Home Screen
  | 'denied' // the person blocked notifications for this site
  | 'off'
  | 'on'

const functionUrl = () => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/notify`

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) throw new Error('The app is still getting ready. Close it, open it again, and try once more.')
  return reg
}

export async function pushState(): Promise<PushState> {
  if (!supabase) return 'no-cloud'
  if (!supported()) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

const keyBytes = (b64url: string) => {
  const s = atob(b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4))
  return Uint8Array.from(s, c => c.charCodeAt(0))
}

async function save(sub: PushSubscription) {
  const j = sub.toJSON()
  const { error } = await supabase!.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth })
  if (error) throw new Error(error.message)
}

/** Asks for permission (if needed), subscribes this phone and saves it for the signed-in person. */
export async function enablePush() {
  if (!supabase) throw new Error('Cloud accounts are not set up in this build.')
  if (!supported()) throw new Error(isIos() ? 'On iPhone, add PinOrbit to your Home Screen first (Share → Add to Home Screen), then open it from there.' : 'This browser cannot show notifications. Use Chrome on your phone.')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked for this site. Allow them in your phone or browser settings, then try again.' : 'Notifications were not allowed.')
  let publicKey: string
  try {
    const res = await fetch(functionUrl())
    if (!res.ok) throw new Error(String(res.status))
    publicKey = (await res.json()).publicKey
  } catch {
    throw new Error('Could not reach the notification service. Check your internet, or ask the app owner to finish the notification setup in Supabase.')
  }
  const reg = await registration()
  const key = keyBytes(publicKey)
  let sub = await reg.pushManager.getSubscription()
  // A subscription made with an older key must be replaced.
  const same = (s: PushSubscription) => {
    const k = s.options.applicationServerKey
    return !!k && new Uint8Array(k).every((b, i) => b === key[i]) && new Uint8Array(k).length === key.length
  }
  if (sub && !same(sub)) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await save(sub)
}

/** Stops notifications on this phone and forgets its push address. */
export async function disablePush() {
  if (!supabase || !supported()) return
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await supabase.rpc('remove_push_subscription', { p_endpoint: sub.endpoint }).then(
    () => undefined,
    () => undefined,
  )
  await sub.unsubscribe().catch(() => undefined)
}

/** Re-saves this phone's push address for whoever is signed in (e.g. after switching accounts). */
export async function refreshPush() {
  if (!supabase || !supported() || Notification.permission !== 'granted') return
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) await save(sub).catch(() => undefined)
}

/** Sends a test notification to all of the signed-in person's phones. Returns how many phones. */
export async function sendTestPush(): Promise<number> {
  const { data, error } = await supabase!.rpc('send_test_push')
  if (error) throw new Error(error.message)
  return data as number
}
