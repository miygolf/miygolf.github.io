// MYR amounts are integer sen everywhere (RM 1.00 = 100 sen). No floating point is ever used for money.

export const MAX_SEN = 100_000_000_00; // RM 100,000,000 safety cap, well inside the integer range

/** 125000 -> "RM 1,250.00". Pure integer arithmetic. */
export function formatMYR(sen: number): string {
  if (!Number.isSafeInteger(sen)) throw new RangeError("amount must be a whole number of sen");
  const negative = sen < 0;
  const abs = Math.abs(sen);
  const ringgit = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  const grouped = String(ringgit).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}RM ${grouped}.${cents}`;
}

/**
 * User input -> sen, or null when it is not a valid amount.
 * Accepts "250", "250.5", "1,250.00", "RM 250"; rejects more than 2 decimals, negatives, exponents, junk.
 * Parsed from the digits as text, so "0.1 + 0.2"-style float errors cannot occur.
 */
export function parseMYRToSen(input: string): number | null {
  const cleaned = input.trim().replace(/^RM\s*/i, "").replace(/,/g, "");
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) return null;
  const sen = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  return sen <= MAX_SEN ? sen : null;
}

/** Whole credits left to book. Never negative. */
export function availableCredits(p: { total_credits: number; reserved_credits: number; used_credits: number }): number {
  return Math.max(0, p.total_credits - p.reserved_credits - p.used_credits);
}
