/* Service worker of the business portal.
 *
 * SAFETY RULES (do not relax without a security review):
 *  - It stores only files that are the same for everyone: built JS/CSS, icons, the manifest and the static /drafts page.
 *  - It never stores business pages, server actions, API answers, Supabase traffic or signed file links. No figures from the
 *    books are ever kept on the device by this file.
 *  - Without a connection only /drafts opens. Posting, stock and bank work always need the server.
 */
const CACHE = "business-portal-v2";
const FIXED = ["/icons/icon-192.png", "/icons/icon-512.png", "/icons/logo.webp"];
const good = (res) => res && res.ok && res.type === "basic" && !res.redirected;

/** Keeps the drafts page together with the exact script and style files it needs. */
async function keepDrafts() {
  const cache = await caches.open(CACHE), res = await fetch("/drafts", { credentials: "omit", cache: "no-cache" });
  if (!good(res)) return;
  const html = await res.clone().text(), files = [...new Set(html.match(/\/_next\/static\/[^"'\\ )]+/g) || [])];
  await Promise.all(files.map(async (f) => { if (!(await cache.match(f))) { const r = await fetch(f); if (good(r)) await cache.put(f, r); } }));
  const css = files.filter((f) => f.endsWith(".css"));
  await Promise.all(css.map(async (f) => { const c = await cache.match(f); const t = c ? await c.text() : ""; for (const m of t.matchAll(/url\(([^)]+\.woff2)\)/g)) { const u = new URL(m[1].replace(/["']/g, ""), new URL(f, location.origin)).href; if (!(await cache.match(u))) { const r = await fetch(u).catch(() => null); if (good(r)) await cache.put(u, r); } } }));
  await cache.put("/drafts", res); // last, so a half-loaded set never replaces a working one
}
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FIXED)).then(keepDrafts).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("message", (e) => { if (e.data === "keep-drafts") e.waitUntil(keepDrafts().catch(() => {})); });

self.addEventListener("fetch", (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(caches.open(CACHE).then(async (c) => { const hit = await c.match(req); if (hit) return hit; const res = await fetch(req); if (good(res)) c.put(req, res.clone()); return res; }));
  } else if (url.pathname.startsWith("/icons/")) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
  } else if (req.mode === "navigate") {
    // Always the network. Without one, every address leads to the drafts page.
    event.respondWith(fetch(req).catch(async () => {
      const page = await caches.match("/drafts"); if (!page) return Response.error();
      return url.pathname === "/drafts" ? page : Response.redirect("/drafts", 302);
    }));
  }
});
