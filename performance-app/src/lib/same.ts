/** The same content: the order of the fields does not matter, and "null" is the same as "not there". */
export function same(a: unknown, b: unknown): boolean {
  if (a === b || (a == null && b == null)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a == null || b == null) return false
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(k => same(x[k], y[k]))
}

/** Bookkeeping of the sync itself: never a reason to say that two copies differ. */
const bare = (r: object) => ({ ...r, updatedAt: null, rev: null, deleted: !!(r as { deleted?: boolean }).deleted })
export const sameRecord = (a: object | undefined, b: object | undefined) => !!a && !!b && same(bare(a), bare(b))
