"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { Ran } from "@/lib/coach/sync";

/** Asks for one update. When you pressed a button (force) and one is already running, it waits for that one and then runs. */
export async function askSync(v: { force?: boolean; all?: boolean } = {}): Promise<Ran> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch("/api/coach-sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) }); if (!r.ok) return { state: "error", error: "The update did not start. Reload the page." };
      const x = (await r.json()) as Ran; if (x.state !== "busy" || !v.force || i >= 7) return x;
    } catch { return { state: "error", error: "No connection. It is tried again by itself." }; }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}
/** Brings in what was entered in MIY portal: when the portal is opened, when you come back to it, and every 5 minutes. */
export function CoachAuto() {
  const router = useRouter();
  useEffect(() => {
    let last = 0, on = true;
    const go = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine || Date.now() - last < 60e3) return; last = Date.now();
      const r = await askSync(); if (on && r.state === "done" && r.posted && !document.querySelector("[role=dialog]")) router.refresh();
    };
    void go(); const t = setInterval(go, 5 * 60e3); document.addEventListener("visibilitychange", go);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, [router]);
  return null;
}
