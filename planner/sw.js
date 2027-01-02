/* Nusa Planner service worker. Bump VERSION when files change so phones pick up the update. */
const PREFIX = "miy-planner-";
const VERSION = PREFIX + "v47";
/* the receipt reader (9 MB) is fetched at the first scan and stays through updates; change the number when a file in vendor/scan changes */
const SCAN = PREFIX + "scan-1";
const CORE = ["./", "./app.css", "./scan.js", "./manifest.webmanifest", "./fonts/hanken.woff2", "./vendor/jspdf.umd.min.js",
  "./icons/nusa-240.jpg", "./icons/nusa-192.png", "./icons/nusa-512.png", "./icons/nusa-maskable-512.png", "./icons/nusa-touch-180.png", "./icons/nusa-badge.png", "./icons/duitnow-qr.png",
  ...["app", "ui", "util", "store", "coach", "calendar", "money", "tax", "prayer", "goal", "sync", "report", "importer", "sample", "forms", "v-home", "v-plan", "v-life", "v-family", "v-money", "v-tax", "v-settings", "holidays", "quick", "rules", "ics", "bank", "insight", "share", "v-week", "v-days", "v-more", "v-quick", "compass", "v-qibla", "merge", "v-scan", "notify", "push", "sqlite", "dooit", "capture", "record", "v-pro", "receipt", "couple", "v-couple", "lang", "ms", "lock", "v-mfa", "gcal", "v-gcal"].map(n => `./js/${n}.js`)];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(CORE.map(u => new Request(u, { cache: "reload" })));
    self.skipWaiting();
  })());
});
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    /* only our own old caches; other apps share this origin */
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== VERSION && k !== SCAN) await caches.delete(k);
    await self.clients.claim();
  })());
});
async function scanFile(req) {
  const c = await caches.open(SCAN);
  const hit = await c.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200) await c.put(req.url, res.clone()).catch(() => {});
  return res;
}
/* a reminder from the server; iPhones insist that every message is shown */
self.addEventListener("push", e => {
  let n = {};
  try { n = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(n.title || "Nusa Planner", { body: n.body || "", tag: n.k || "nusa", icon: "icons/nusa-192.png", badge: "icons/nusa-badge.png", data: { go: n.go || "#/home" } }));
});
/* a tap on a reminder opens the planner at the screen it is about */
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const go = (e.notification.data && e.notification.data.go) || "#/home";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) if (new URL(c.url).pathname.startsWith("/planner/")) { c.postMessage({ go }); return c.focus(); }
    return self.clients.openWindow("/planner/" + go);
  })());
});
/* All files of one version belong together, so they come from the saved copy; a new version replaces all of them at once. */
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith("/planner/")) return;
  if (url.pathname.startsWith("/planner/vendor/scan/")) { e.respondWith(scanFile(req)); return; }
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(req.mode === "navigate" ? "./" : req, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
