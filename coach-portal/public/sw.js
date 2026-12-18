/* Service worker for the coaching portal.
 *
 * SAFETY RULES (do not relax without a security review):
 *  - It only ever stores files that are the same for everyone: built JS/CSS (/_next/static), icons, the manifest and the offline page.
 *  - It never stores pages, server-action calls, API responses, Supabase traffic, signed media URLs or anything with a cookie-dependent
 *    answer. Private data is therefore never on the device in a cache, and signing out leaves nothing behind.
 *  - Page navigations always go to the network; the cached offline page is shown only when the network is unreachable.
 */
const VERSION = "v1";
const ASSETS = `portal-assets-${VERSION}`;
const PRECACHE = ["/offline.html", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(ASSETS).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("portal-") && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const cacheable = (res) => res && res.ok && res.type === "basic";

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return; // server actions and uploads are POST/PUT: never touched
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, signed media URLs, fonts on other hosts: network only
  if (req.headers.has("range")) return; // video streaming

  // Hashed build output never changes: serve from cache, fill on first use.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(ASSETS).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (cacheable(res)) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // Small public files: show the cached copy, refresh it in the background.
  if (url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest" || url.pathname === "/offline.html") {
    event.respondWith(
      caches.open(ASSETS).then(async (cache) => {
        const hit = await cache.match(req);
        const refresh = fetch(req).then((res) => { if (cacheable(res)) cache.put(req, res.clone()); return res; }).catch(() => hit);
        return hit || refresh;
      }),
    );
    return;
  }

  // Pages: network only; a friendly page when there is no connection.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/offline.html").then((r) => r || Response.error())));
  }
  // Everything else (RSC payloads, API, images from the app): default network behaviour.
});
