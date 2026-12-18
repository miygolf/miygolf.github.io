"use client";
import { useSyncExternalStore } from "react";

/**
 * False during server rendering and until React has taken over in the browser.
 * Submit buttons wait for it, so a quick tap on a slow phone can never trigger the
 * browser's own form submission (which would put the password in the address bar).
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(() => () => {}, () => true, () => false);
}
