/* MIY Golf Coach Portal service worker. Bump VERSION when files change so phones pick up the update. */
const PREFIX = "miy-portal-";
const VERSION = PREFIX + "v26";
/* the receipt reader (9 MB) is fetched at the first scan and stays through updates; change the number when a file in vendor/scan changes */
const SCAN = PREFIX + "scan-1";
const HOME = "./";
const CORE = [HOME, "./scan.js", "./fonts/geist.woff2", "./manifest.webmanifest", "./vendor/html2canvas.min.js", "./icons/icon-192.png", "./icons/badge.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./icons/apple-touch-icon.png", "./icons/duitnow-qr.png"];
/* must match the stylesheet link in index.html */
const FONTS = "https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@600;700&family=Inter:wght@400;500;600&display=swap";
const SLOW = 4000; /* weak signal at the range: stop waiting and open the saved copy */

async function saveFonts(c) {
  const res = await fetch(FONTS);
  if (!res.ok) return;
  await c.put(FONTS, res.clone());
  const css = await res.text();
  const files = new Set([...css.matchAll(/\/\* latin \*\/[^}]*?url\(([^)]+)\)/g)].map(m => m[1]));
  await Promise.all([...files].map(u => c.add(u)));
}

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(CORE.map(u => new Request(u, { cache: "reload" })));
    /* fonts are a bonus: a weak signal must not hold up the update */
    await Promise.race([saveFonts(c).catch(() => {}), new Promise(ok => setTimeout(ok, 6000))]);
    self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    /* only remove our own old caches; other apps share this origin */
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== VERSION && k !== SCAN) await caches.delete(k);
    await self.clients.claim();
  })());
});

/* network first so updates show up; saved copy when offline, slow or the server has a problem */
async function appFile(e) {
  const req = e.request, nav = req.mode === "navigate", key = nav ? HOME : req;
  const c = await caches.open(VERSION);
  const net = fetch(req.url, { cache: "no-cache" }).then(async res => {
    if (res.ok) await c.put(key, res.clone());
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  const hit = await c.match(key, { ignoreSearch: true });
  if (!hit) return net;
  const slow = new Promise(ok => setTimeout(() => ok(hit), SLOW));
  return Promise.race([net.then(res => (res.ok ? res : hit), () => hit), slow]);
}

async function scanFile(req) {
  const c = await caches.open(SCAN);
  const hit = await c.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200) await c.put(req.url, res.clone()).catch(() => {});
  return res;
}

async function fontFile(req) {
  const c = await caches.open(VERSION);
  const hit = await c.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") await c.put(req, res.clone());
  return res;
}

/* a student asked for a lesson (supabase/push.sql). iPhones insist that every message is shown, also while the portal is open */
self.addEventListener("push", e => {
  let n = {};
  try { n = e.data.json(); } catch (x) {}
  e.waitUntil((async () => {
    await self.registration.showNotification(n.title || "MIY Portal", { body: n.body || "", tag: n.k || "miy", icon: "icons/icon-192.png", badge: "icons/badge.png", data: { go: "asks" } });
    for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) if (new URL(c.url).pathname.startsWith("/portal/")) c.postMessage({ asks: 1 });
    try { const w = (await self.registration.getNotifications()).filter(x => x.tag.startsWith("a|")).length; if (w && self.navigator.setAppBadge) await self.navigator.setAppBadge(w); } catch (x) {}
  })());
});
/* a tap opens the portal on Today, where the requests are */
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) if (new URL(c.url).pathname.startsWith("/portal/")) { c.postMessage({ go: "asks" }); return c.focus(); }
    return self.clients.openWindow("/portal/?go=asks");
  })());
});

/* sign-in and sync (Supabase) are never touched here */
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith("/portal/vendor/scan/")) e.respondWith(scanFile(req));
  else if (url.origin === location.origin && url.pathname.startsWith("/portal/")) e.respondWith(appFile(e));
  else if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") e.respondWith(fontFile(req));
});
