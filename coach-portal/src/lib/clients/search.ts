import { EXPERIENCE_LEVELS, LEVEL_FILTERS, STATUS_FILTERS } from "./schemas";

export const PAGE_SIZE = 20;

/**
 * Makes free text safe to embed in a PostgREST `or(...)` filter: drops the characters that
 * have meaning there (commas, parentheses, wildcards, quotes, backslashes) and LIKE wildcards.
 */
export function sanitizeSearch(input: unknown): string {
  if (typeof input !== "string") return "";
  return input.replace(/[,()*%_\\"'`:;<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

export function buildSearchFilter(q: string): string | null {
  const s = sanitizeSearch(q);
  if (!s) return null;
  return `full_name.ilike.%${s}%,email.ilike.%${s}%,phone.ilike.%${s}%`;
}

export interface ListParams {
  q: string;
  status: (typeof STATUS_FILTERS)[number];
  level: (typeof LEVEL_FILTERS)[number];
  page: number;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** URL query -> validated params. Anything unexpected falls back to a safe default. */
export function parseListParams(sp: Record<string, string | string[] | undefined>): ListParams {
  const status = first(sp.status);
  const level = first(sp.level);
  const page = Number.parseInt(first(sp.page) ?? "1", 10);
  return {
    q: sanitizeSearch(first(sp.q)),
    status: (STATUS_FILTERS as readonly string[]).includes(status ?? "") ? (status as ListParams["status"]) : "all",
    level: (LEVEL_FILTERS as readonly string[]).includes(level ?? "") ? (level as ListParams["level"]) : "all",
    page: Number.isFinite(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

export function toQueryString(p: Partial<ListParams>): string {
  const u = new URLSearchParams();
  if (p.q) u.set("q", p.q);
  if (p.status && p.status !== "all") u.set("status", p.status);
  if (p.level && p.level !== "all") u.set("level", p.level);
  if (p.page && p.page > 1) u.set("page", String(p.page));
  const s = u.toString();
  return s ? `?${s}` : "";
}

export const isLevel = (v: string): v is (typeof EXPERIENCE_LEVELS)[number] => (EXPERIENCE_LEVELS as readonly string[]).includes(v);
