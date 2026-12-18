"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Registers the service worker (production only: in development it would serve stale code). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => { /* optional enhancement */ });
  }, []);
  return null;
}

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
};

/** Tells people when saving will not work, instead of letting buttons fail one by one. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="safe-top fixed inset-x-0 top-0 z-[60] flex items-center justify-center gap-2 bg-charcoal px-4 pb-2 text-sm font-medium text-white">
      <WifiOff className="size-4 shrink-0" aria-hidden /> You are offline. You can look around, but changes cannot be saved until you reconnect.
    </div>
  );
}

const DISMISS_KEY = "install-dismissed-at";
const DISMISS_DAYS = 14;
const noopSubscribe = () => () => {};
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent);
const recentlyDismissed = () => {
  try { const t = Number(localStorage.getItem(DISMISS_KEY)); return t > 0 && Date.now() - t < DISMISS_DAYS * 86400000; } catch { return false; }
};

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/** "Add to home screen" card. Chrome/Android uses the native prompt; iPhone Safari gets the manual steps. Hidden once installed. */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<InstallEvent | null>(null);
  const [hidden, setHidden] = useState(false);
  const installed = useSyncExternalStore(noopSubscribe, standalone, () => true);
  const ios = useSyncExternalStore(noopSubscribe, isIos, () => false);
  const dismissed = useSyncExternalStore(noopSubscribe, recentlyDismissed, () => true);

  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e as InstallEvent); };
    const onInstalled = () => { setDeferred(null); setHidden(true); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (installed || dismissed || hidden || (!deferred && !ios)) return null;
  const dismiss = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* private mode */ } setHidden(true); };

  return (
    <div role="region" aria-label="Install the app" className="mb-6 flex items-start gap-3 rounded-xl border bg-card p-4 shadow-sm">
      <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Download className="size-4" /></span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">Add this app to your home screen</p>
        {deferred ? (
          <p className="mt-0.5 text-muted-foreground">Open your bookings, lessons and drills in one tap, full screen.</p>
        ) : (
          <p className="mt-0.5 text-muted-foreground">Tap <Share className="mx-0.5 inline size-3.5 align-text-bottom" aria-label="Share" /> in Safari, then <strong className="font-semibold">Add to Home Screen</strong>.</p>
        )}
        {deferred && (
          <Button size="sm" className="mt-3" onClick={async () => { await deferred.prompt(); const c = await deferred.userChoice; setDeferred(null); if (c.outcome === "dismissed") dismiss(); }}>Install</Button>
        )}
      </div>
      <Button type="button" variant="ghost" size="icon" aria-label="Not now" onClick={dismiss}><X className="size-4" aria-hidden /></Button>
    </div>
  );
}
