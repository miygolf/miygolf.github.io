"use client";
import { useSyncExternalStore } from "react";
import { LOOK, LOOK_EVENT, MODE } from "./look-script";
// How the portal looks on this phone or computer. Kept on the device, so every person chooses their own.
export type Look = "earth" | "navy";
export type Mode = "light" | "dark" | "auto";
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const sub = (cb: () => void) => { const q = matchMedia("(prefers-color-scheme: dark)"); for (const e of [LOOK_EVENT, "storage"]) addEventListener(e, cb); q.addEventListener?.("change", cb); return () => { for (const e of [LOOK_EVENT, "storage"]) removeEventListener(e, cb); q.removeEventListener?.("change", cb); }; };
const change = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: only until the page is closed */ } dispatchEvent(new Event(LOOK_EVENT)); };
export const setLook = (v: Look) => change(LOOK, v);
export const setMode = (v: Mode) => change(MODE, v);
export const useLook = (): Look => useSyncExternalStore(sub, () => (get(LOOK) === "navy" ? "navy" : "earth"), () => "earth");
export const useMode = (): Mode => useSyncExternalStore(sub, () => { const m = get(MODE); return m === "dark" || m === "auto" ? m : "light"; }, () => "light");
export const useDark = () => useSyncExternalStore(sub, () => document.documentElement.hasAttribute("data-dark"), () => false);
