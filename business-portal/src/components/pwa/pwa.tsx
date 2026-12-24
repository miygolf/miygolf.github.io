"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Download, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then(() => navigator.serviceWorker.ready).then((r) => r.active?.postMessage("keep-drafts")).catch(() => {});
  }, []);
  return null;
}
const sub = (cb: () => void) => { addEventListener("online", cb); addEventListener("offline", cb); return () => { removeEventListener("online", cb); removeEventListener("offline", cb); }; };
export const useOnline = () => useSyncExternalStore(sub, () => navigator.onLine, () => true);
export function OfflineBanner() {
  if (useOnline()) return null;
  return <div role="status" className="safe-top sticky top-0 z-[60] flex items-center justify-center gap-2 bg-charcoal px-4 pb-2 text-center text-sm font-medium text-white"><WifiOff className="size-4 shrink-0" aria-hidden /><span>You are offline. Nothing can be posted. <Link href="/drafts" className="underline">Write a draft</Link> and send it later.</span></div>;
}

const KEY = "install-dismissed", none = () => () => {};
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
export function InstallPrompt() {
  const [ev, setEv] = useState<InstallEvent | null>(null);
  const [hidden, setHidden] = useState(false);
  const installed = useSyncExternalStore(none, () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true, () => true);
  const ios = useSyncExternalStore(none, () => /iphone|ipad/i.test(navigator.userAgent), () => false);
  const dismissed = useSyncExternalStore(none, () => { try { return Date.now() - Number(localStorage.getItem(KEY) ?? 0) < 30 * 86400000; } catch { return false; } }, () => true);
  useEffect(() => { const f = (e: Event) => { e.preventDefault(); setEv(e as InstallEvent); }; addEventListener("beforeinstallprompt", f); return () => removeEventListener("beforeinstallprompt", f); }, []);
  if (installed || dismissed || hidden || (!ev && !ios)) return null;
  const close = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ } setHidden(true); };
  return (
    <div className="no-print mb-5 flex items-center gap-3 rounded-xl border bg-card p-3.5 text-sm">
      <Download className="size-5 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1"><b className="font-semibold">Install on your phone.</b> {ev ? "Opens full screen, like an app." : "Tap Share, then Add to Home Screen."}</p>
      {ev && <Button size="sm" onClick={async () => { await ev.prompt(); await ev.userChoice; close(); }}>Install</Button>}
      <button type="button" onClick={close} aria-label="Not now" className="flex size-11 items-center justify-center rounded-lg hover:bg-muted"><X className="size-4" /></button>
    </div>
  );
}
