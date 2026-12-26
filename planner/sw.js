/* MIY Planner service worker. Bump VERSION when files change so phones pick up the update. */
const PREFIX = "miy-planner-";
const VERSION = PREFIX + "v4";
const CORE = ["./", "./app.css", "./manifest.webmanifest", "./fonts/hanken.woff2", "./vendor/jspdf.umd.min.js",
  "./icons/logo-240.jpg", "./icons/miy-512.png", "./icons/nusa-192.png", "./icons/nusa-512.png", "./icons/nusa-maskable-512.png", "./icons/nusa-touch-180.png",
  ...["app", "ui", "util", "store", "coach", "calendar", "money", "tax", "prayer", "goal", "sync", "report", "importer", "sample", "forms", "v-home", "v-plan", "v-life", "v-family", "v-money", "v-tax", "v-settings", "holidays", "quick", "rules", "ics", "bank", "insight", "share", "v-week", "v-days", "v-more", "v-quick", "compass", "v-qibla", "merge"].map(n => `./js/${n}.js`)];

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
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});
/* All files of one version belong together, so they come from the saved copy; a new version replaces all of them at once. */
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith("/planner/")) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(req.mode === "navigate" ? "./" : req, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
