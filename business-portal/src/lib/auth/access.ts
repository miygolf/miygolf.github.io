// Pure rules shared by server and browser. The database enforces the same permissions; this only decides what to show.
export type Role = "owner" | "manager" | "coach" | "sales" | "accountant";
export const ROLE_NAMES: Record<Role, string> = { owner: "Business Owner", manager: "Admin / Manager", coach: "Golf Coach", sales: "Sales / Inventory Staff", accountant: "Accountant" };
export interface Access { userId: string; businessId: string; name: string; logoPath: string | null; role: Role; memberId: string; permissions: string[]; fullName: string; email: string }
export const can = (a: Pick<Access, "permissions">, ...any: string[]) => any.some((p) => a.permissions.includes(p));

/** Only same-site relative paths after sign-in (blocks //evil.com, /\evil.com and https://evil.com). */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f]/.test(next) || next.startsWith("/login")) return "/dashboard";
  return next;
}
