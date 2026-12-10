// Phone notifications for MIY Golf Performance. Loaded by the app's service worker (sw.js).
// The `notify` Edge Function sends { title, body, url, tag }; `url` is relative to the app,
// e.g. "coaching" or "coaching/students/<id>".

self.addEventListener('push', event => {
  let d = {}
  try {
    d = event.data ? event.data.json() : {}
  } catch {
    d = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(d.title || 'MIY Golf', {
        body: d.body || '',
        icon: 'icons/icon-192.png',
        badge: 'icons/badge-96.png',
        tag: d.tag || undefined,
        data: { url: d.url || '' },
      })
      // Tell open copies of the app to refresh their "New" badges.
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      open.forEach(c => c.postMessage({ type: 'miy-push' }))
    })(),
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const target = new URL((event.notification.data && event.notification.data.url) || '', self.registration.scope).href
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const app = open.find(c => c.url.startsWith(self.registration.scope))
      if (app) {
        await app.focus()
        if ('navigate' in app) {
          try {
            await app.navigate(target)
            return
          } catch {
            /* not controlled yet: fall through */
          }
        }
        app.postMessage({ type: 'miy-open', url: target })
        return
      }
      await self.clients.openWindow(target)
    })(),
  )
})
