"use client";
import { useActionState, useEffect, useState } from "react";
import { Bell, BellOff, Download, Smartphone } from "lucide-react";
import { FormMessage } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { testPushAction } from "@/features/notifications/actions";
import { currentPushSubscription, forgetThisDevice } from "./sw-register";
import { appLabel, appShortName, type AppRole } from "@/lib/pwa-apps";
import { BRAND } from "@/lib/brand";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const toKey = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const standalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Install the app, and turn phone notifications on or off for this device.
 * vapidKey is null while the academy has not set up phone notifications.
 */
export function AppOnPhone({ vapidKey, app, apps }: { vapidKey: string | null; app: AppRole | null; apps: AppRole[] }) {
  // The app this page offers (Student, Coach or Parent), else the general one.
  const appName = app ? appShortName(app) : BRAND.short;
  const others = apps.filter((a) => a !== app);
  const [ready, setReady] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testState, test] = useActionState(testPushAction, null);

  useEffect(() => {
    setInstalled(standalone());
    setIos(isIos());
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setSupported(ok);
    if (ok) setPermission(Notification.permission);
    currentPushSubscription().then((s) => setOn(Boolean(s)), () => undefined).finally(() => setReady(true));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setPrompt(null);
  }

  async function turnOn() {
    if (!vapidKey) return;
    setBusy(true);
    setError(null);
    try {
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== "granted") throw new Error("Notifications were not allowed.");
      const active = reg.active ? reg : await navigator.serviceWorker.ready;
      const sub = await active.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(vapidKey) });
      const res = await fetch("/api/push/subscription", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) {
        await sub.unsubscribe().catch(() => undefined);
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Could not save this phone. Please try again.");
      }
      setOn(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not turn notifications on.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    await forgetThisDevice();
    setOn(false);
    setBusy(false);
  }

  return (
    <div className="space-y-5 text-sm">
      <div className="flex gap-3">
        <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-slate" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">App on this phone</p>
          {installed ? (
            <p className="text-slate" data-testid="install-state">Installed. Open {appName} from your home screen.</p>
          ) : prompt ? (
            <>
              <p className="text-slate">Add {appName} to your home screen. It opens full screen, like any app.</p>
              <Button size="sm" variant="secondary" className="mt-2" onClick={install} data-testid="install-app">
                <Download className="h-4 w-4" /> Install app
              </Button>
            </>
          ) : ios ? (
            <p className="text-slate" data-testid="install-state">In Safari, tap Share, then <b>Add to Home Screen</b>.</p>
          ) : (
            <p className="text-slate" data-testid="install-state">Open the browser menu (⋮) and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>
          )}
          {others.length > 0 && (
            <p className="mt-2 text-xs text-slate" data-testid="other-apps">
              {installed ? "To add another app, open this page in your browser. " : "Also: "}
              {others.map((a, i) => (
                <span key={a}>
                  {i > 0 && " · "}
                  {/* A full page load, so the browser offers that app's install. */}
                  <a href={`/account?app=${a}#app`} className="underline">{appLabel(a)} app</a>
                </span>
              ))}
            </p>
          )}
        </div>
      </div>

      <div className="flex gap-3">
        {on ? <Bell className="mt-0.5 h-5 w-5 shrink-0 text-slate" aria-hidden="true" /> : <BellOff className="mt-0.5 h-5 w-5 shrink-0 text-slate" aria-hidden="true" />}
        <div className="min-w-0 flex-1">
          <p className="font-medium">Notifications on this phone</p>
          {!vapidKey ? (
            <p className="text-slate">Not available yet: the academy has not turned phone notifications on.</p>
          ) : !ready ? (
            <p className="text-slate">Checking…</p>
          ) : !supported ? (
            <p className="text-slate">
              {ios && !installed
                ? "On iPhone, install the app first (above), then open it from the home screen and turn notifications on here."
                : "This browser cannot show notifications. Try Chrome on Android, or the installed app."}
            </p>
          ) : permission === "denied" && !on ? (
            <p className="text-slate">Notifications are blocked for this site. Allow them in the browser&apos;s site settings, then come back.</p>
          ) : on ? (
            <>
              <p className="text-slate" data-testid="push-state">On. Lesson reminders and news appear on this phone, even when the app is closed.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={turnOff} disabled={busy} data-testid="push-off">
                  Turn off
                </Button>
                <form action={test}>
                  <SubmitButton size="sm" variant="ghost" pendingText="Sending…" data-testid="push-test">
                    Send a test
                  </SubmitButton>
                </form>
              </div>
              <div className="mt-2">
                <FormMessage state={testState} />
              </div>
            </>
          ) : (
            <>
              <p className="text-slate" data-testid="push-state">Off. Turn on to get reminders and news on this phone.</p>
              <Button size="sm" className="mt-2" onClick={turnOn} disabled={busy} data-testid="push-on">
                {busy ? "Turning on…" : "Turn on notifications"}
              </Button>
            </>
          )}
          {error && <p className="mt-2 text-danger" role="alert">{error}</p>}
          <p className="mt-2 text-xs text-slate">Only this phone. Signing out turns it off here.</p>
        </div>
      </div>
    </div>
  );
}
