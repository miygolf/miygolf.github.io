/* Academy service worker (Nusa Golf, Riise Golf Academy: the page registers it
 * with ?name=<academy name>; without it the name is Nusa Golf).
 *
 * Privacy rule: only public, non-personal files are ever stored here: the
 * offline page, icons, the manifest and the build's static files (scripts,
 * styles, fonts under /_next/static, which are the same for everyone).
 * Pages, API answers, Supabase data, receipts and videos are never cached:
 * they always come from the network, so a shared phone keeps nobody's data.
 */
const NAME = new URL(self.location.href).searchParams.get("name") || "Nusa Golf";
const VERSION = "nusa-v1";
const SHELL = `${VERSION}-shell`;
const STATIC = `${VERSION}-static`;
const OFFLINE_URL = "/offline";
const SHELL_FILES = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
];
const MAX_STATIC = 250;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await cache.addAll(SHELL_FILES);
      // The offline page's own scripts, styles and fonts, so it renders offline.
      try {
        const html = await (await fetch(OFFLINE_URL, { cache: "no-store" })).text();
        const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || [])];
        const statics = await caches.open(STATIC);
        await Promise.all(assets.map((a) => statics.add(a).catch(() => undefined)));
      } catch {
        /* the offline page still works without them */
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = [SHELL, STATIC];
      for (const key of await caches.keys()) {
        if (!keep.includes(key)) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_STATIC; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, push services…: never touched

  // Pages: always the network; the offline page only when there is none.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match(OFFLINE_URL)) || Response.error()),
    );
    return;
  }

  // Build files are immutable and identical for everyone: cache first.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === "basic") {
          await cache.put(req, res.clone());
          trim(cache);
        }
        return res;
      })(),
    );
    return;
  }

  // Icons and the manifest: from the install-time copy, else the network.
  if (SHELL_FILES.includes(url.pathname) && url.pathname !== OFFLINE_URL) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
  }
  // Everything else (pages' data, API routes, receipts, PDFs): network only.
});

// ---------------------------------------------------------------------------
// Phone notifications
// ---------------------------------------------------------------------------
const safePath = (p) => (typeof p === "string" && p.startsWith("/") && !p.startsWith("//") ? p : "/notifications");

self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { title: NAME, body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(d.title || NAME, {
      body: d.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: d.tag || undefined,
      data: { url: safePath(d.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          await w.focus();
          if ("navigate" in w) await w.navigate(target).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});

// The push service replaced this device's address: tell the server (the
// signed-in person's session cookie goes with it).
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const options = event.oldSubscription && event.oldSubscription.options;
      const sub = event.newSubscription || (options ? await self.registration.pushManager.subscribe(options) : null);
      if (!sub) return;
      await fetch("/api/push/subscription", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      }).catch(() => undefined);
    })(),
  );
});
