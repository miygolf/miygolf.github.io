"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
/** Keeps figures current while the page is open: every minute, and when you come back to it. */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible" && navigator.onLine && !document.querySelector("[role=dialog]")) router.refresh(); };
    const t = setInterval(go, seconds * 1000); document.addEventListener("visibilitychange", go);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, [router, seconds]);
  return null;
}
