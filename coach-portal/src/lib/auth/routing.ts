export type UserRole = "coach" | "client";
export type AccountStatus = "pending" | "active" | "rejected" | "suspended";

export interface AccessProfile {
  role: UserRole;
  status: AccountStatus;
}

export const COACH_HOME = "/coach/dashboard";
export const CLIENT_HOME = "/app/dashboard";
export const PENDING_PAGE = "/pending-approval";

/** Where a signed-in person belongs. Single source of truth for redirects. */
export function homePathFor(profile: AccessProfile | null): string {
  if (!profile) return "/login";
  if (profile.status !== "active") return PENDING_PAGE;
  return profile.role === "coach" ? COACH_HOME : CLIENT_HOME;
}

/** May this person use the given area? Only active accounts get protected data. */
export function canAccess(profile: AccessProfile | null, area: "coach" | "client"): boolean {
  if (!profile || profile.status !== "active") return false;
  return profile.role === area;
}

/**
 * Accepts only same-site relative paths for post-login redirects (blocks
 * open redirects such as //evil.com, /\evil.com or https://evil.com).
 */
export function safeNextPath(next: unknown): string | null {
  if (typeof next !== "string") return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null;
  if (/[\u0000-\u001f]/.test(next)) return null;
  return next;
}

/** After sign-in: honour `next` only if that area belongs to the person's role. */
export function postLoginPath(profile: AccessProfile, next: unknown): string {
  const home = homePathFor(profile);
  const safe = safeNextPath(next);
  if (!safe) return home;
  const area = safe === "/coach" || safe.startsWith("/coach/") ? "coach" : safe === "/app" || safe.startsWith("/app/") ? "client" : null;
  if (area && canAccess(profile, area)) return safe;
  return home;
}

export const STATUS_COPY: Record<Exclude<AccountStatus, "active">, { title: string; body: string }> = {
  pending: {
    title: "Awaiting approval",
    body: "Thanks for registering. Coach Iqbal reviews every new account personally. You will be able to sign in to your portal as soon as you are approved.",
  },
  rejected: {
    title: "Registration not approved",
    body: "Your registration was not approved. If you think this is a mistake, please contact your coach directly.",
  },
  suspended: {
    title: "Account suspended",
    body: "Your access is currently suspended. Please contact your coach to reactivate your account.",
  },
};
