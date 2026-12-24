/* Works without internet after the first check. The app list is filled in by scripts/sw-list.mjs at build time. */
const VERSION = 'd3ac8e1ebec1', FILES = ["./","assets/archivo-latin-ext-wdth-normal-7khWdh9v.woff2","assets/archivo-latin-wdth-normal-DY7AcnAa.woff2","assets/index-CchvBMqb.js","assets/index-CswDvvGk.css","icons/apple-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon.svg","icons/maskable-512.png","manifest.webmanifest"]
const APP = 'iac-app-' + VERSION, MODEL = 'iac-model-0.10.21'
addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(FILES))))
addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('iac-') && k !== APP && k !== MODEL).map(k => caches.delete(k)))).then(() => clients.claim())))
addEventListener('message', e => { if (e.data === 'go') skipWaiting() })
addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url), base = new URL('./', location).pathname
  if (r.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(base)) return
  if (u.pathname.startsWith(base + 'vendor/')) return e.respondWith(caches.open(MODEL).then(async c => {
    const hit = await c.match(u.pathname); if (hit) return hit
    const res = await fetch(r); if (res.ok && res.status === 200) e.waitUntil(c.put(u.pathname, res.clone()).catch(() => undefined)); return res
  }))
  e.respondWith(caches.open(APP).then(async c => (await c.match(r.mode === 'navigate' ? './' : r, { ignoreSearch: true })) || fetch(r)))
})
