// Money is kept as whole sen in TypeScript (never added up as decimals) and sent to the database as text.
export type Num = number | string | null | undefined;

/** "1,234.50" -> 123450. Returns null when it is not an amount with at most 2 decimals. */
export function toSen(v: Num): number | null {
  if (v === null || v === undefined) return null;
  const s = typeof v === "number" ? v.toFixed(2) : v.replace(/[,\s]|^RM/gi, "");
  const m = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const sen = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] ? -sen : sen;
}
export const fromSen = (sen: number) => `${sen < 0 ? "-" : ""}${Math.floor(Math.abs(sen) / 100)}.${String(Math.abs(sen) % 100).padStart(2, "0")}`;
export const addSen = (values: Num[]) => values.reduce<number>((t, v) => t + (toSen(v) ?? 0), 0);

const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** 1234.5 -> "1,234.50"; negatives as "-1,234.50". */
export function amount(v: Num): string {
  const [a = "0", b = "00"] = fromSen(toSen(v) ?? 0).split(".");
  return a.startsWith("-") ? `-${group(a.slice(1))}.${b}` : `${group(a)}.${b}`;
}
export const rm = (v: Num) => { const a = amount(v); return a.startsWith("-") ? `-RM ${a.slice(1)}` : `RM ${a}`; };
/** For chart axes: 12500 -> "12.5k". */
export const short = (n: number) => { const a = Math.abs(n), s = n < 0 ? "-" : ""; return a >= 1e6 ? `${s}${+(a / 1e6).toFixed(1)}m` : a >= 1000 ? `${s}${+(a / 1000).toFixed(1)}k` : `${s}${Math.round(a)}`; };
/** Quantities: 2.00 -> "2", 2.50 -> "2.5". */
export const qty = (v: Num) => String(Number(v ?? 0));
/** quantity x price - discount in sen, rounded like the database (half away from zero). */
export function lineSen(q: Num, price: Num, discount: Num = 0): number {
  const p = toSen(price) ?? 0, qs = toSen(q) ?? 0; // quantity also has at most 2 decimals
  return Math.round((p * qs) / 100) - (toSen(discount) ?? 0);
}
