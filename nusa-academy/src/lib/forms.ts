/** Small helpers for reading FormData in server actions. */

/** Trimmed text, or null when empty. */
export function text(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

/** Checkbox value ("on" or "true" = checked). */
export function checked(fd: FormData, key: string): boolean {
  const v = fd.get(key);
  return v === "on" || v === "true";
}

/** Turns "Name of Place" into "name-of-place". */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Staff pages exist in both the Super Admin and Manager portals. */
export const STAFF_BASES = ["/admin", "/manager"] as const;
export type StaffBase = (typeof STAFF_BASES)[number];
export function staffBase(fd: FormData): StaffBase {
  const v = fd.get("base");
  return v === "/manager" ? "/manager" : "/admin";
}

/** An in-app path to go to after an action (never another site). */
export function safePath(v: FormDataEntryValue | null, fallback: string): string {
  return typeof v === "string" && /^\/[a-z0-9/_-]*(\?[\w=&%.:-]*)?$/i.test(v) && !v.startsWith("//") ? v : fallback;
}
