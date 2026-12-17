import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";

/**
 * One installable app per portal people use on their phone: Student, Coach and
 * Parent. All three are the same website and the same sign-in; each has its own
 * name, icon badge and start page, so they sit side by side on a home screen.
 */
export const APP_ROLES = ["student", "coach", "parent"] as const;
export type AppRole = (typeof APP_ROLES)[number];

export const isAppRole = (v: unknown): v is AppRole => typeof v === "string" && (APP_ROLES as readonly string[]).includes(v);

const LABEL: Record<AppRole, string> = { student: "Student", coach: "Coach", parent: "Parent" };

/** "NUSA Student" (home-screen name, kept short). */
export const appShortName = (role: AppRole) => `${BRAND.short} ${LABEL[role]}`;
/** "Nusa Golf · Student". */
export const appFullName = (role: AppRole) => `${BRAND.defaultName} · ${LABEL[role]}`;
export const appLabel = (role: AppRole) => LABEL[role];

export const appIcon = (role: AppRole, file: "icon-192" | "icon-512" | "maskable-512" | "apple-touch-icon") =>
  `/role-icons/${BRAND.id}/${role}-${file}.png`;

/** Page metadata that makes the browser offer THIS role's app (not the general one). */
export function appMetadata(role: AppRole): Metadata {
  return {
    manifest: `/app-manifest/${role}`,
    appleWebApp: { capable: true, title: appShortName(role), statusBarStyle: "black-translucent" },
    icons: { icon: appIcon(role, "icon-192"), apple: appIcon(role, "apple-touch-icon") },
  };
}
