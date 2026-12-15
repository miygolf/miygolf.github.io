"use client";
import { useEffect } from "react";
import { BRAND } from "@/lib/brand";

// Nusa keeps the plain /sw.js address (changing it would reinstall the worker on every phone).
const SW_URL = BRAND.id === "nusa" ? "/sw.js" : `/sw.js?name=${encodeURIComponent(BRAND.defaultName)}`;

/** Registers the service worker (production builds only; see public/sw.js). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(SW_URL, { scope: "/" }).catch(() => undefined);
  }, []);
  return null;
}

/** This device's push subscription, if any (never waits for a missing worker). */
export async function currentPushSubscription() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Stops phone notifications on this device for whoever is signed in. */
export async function forgetThisDevice() {
  const sub = await currentPushSubscription();
  if (!sub) return;
  await fetch("/api/push/subscription", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  }).catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
}
