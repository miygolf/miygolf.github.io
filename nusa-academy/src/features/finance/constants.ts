type Tone = "neutral" | "dark" | "success" | "warning" | "danger" | "info" | "silver";
type Label = { label: string; tone: Tone };

export const PURCHASE_STATUS: Record<string, Label> = {
  pending_payment: { label: "Waiting for payment", tone: "warning" },
  active: { label: "Active", tone: "success" },
  exhausted: { label: "All used", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  refunded: { label: "Refunded", tone: "info" },
};

export const PAYMENT_STATUS: Record<string, Label> = {
  submitted: { label: "Waiting for verification", tone: "warning" },
  verified: { label: "Verified", tone: "success" },
  rejected: { label: "Not accepted", tone: "danger" },
  refunded: { label: "Refunded", tone: "info" },
  partially_refunded: { label: "Part refunded", tone: "info" },
};

export const ATTENDANCE: { key: string; label: string; tone: Tone; hint: string }[] = [
  { key: "present", label: "Present", tone: "success", hint: "Credit used" },
  { key: "late", label: "Late", tone: "success", hint: "Credit used" },
  { key: "absent", label: "No-show", tone: "danger", hint: "Credit used if the academy charges no-shows" },
  { key: "excused", label: "Excused", tone: "neutral", hint: "No credit used" },
];
export const ATTENDANCE_LABEL: Record<string, Label> = Object.fromEntries(ATTENDANCE.map((a) => [a.key, { label: a.label, tone: a.tone }]));

export const LEDGER_LABEL: Record<string, string> = {
  purchase: "Package started",
  lesson_deduction: "Lesson",
  lesson_reversal: "Credit returned",
  adjustment: "Adjustment",
  extension: "Credits restored (extension)",
  refund: "Refund",
  expiry: "Expired",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
};

export const PAY_RULE_TYPES: { key: string; label: string; unit: "amount" | "percentage" | "none"; hint: string }[] = [
  { key: "per_lesson_fixed", label: "Fixed per lesson", unit: "amount", hint: "RM per lesson taught" },
  { key: "hourly", label: "Hourly", unit: "amount", hint: "RM per hour of lesson time" },
  { key: "percentage", label: "Percentage of lesson value", unit: "percentage", hint: "% of the price paid (package price per credit, or the lesson price)" },
  { key: "group_per_session", label: "Group: per session", unit: "amount", hint: "RM per group session" },
  { key: "group_per_student", label: "Group: per student", unit: "amount", hint: "RM per student who attended (or was charged)" },
  { key: "custom", label: "Custom (set by hand)", unit: "none", hint: "Lines appear with RM 0; set each amount on the statement" },
];
export const PAY_RULE_LABEL: Record<string, string> = Object.fromEntries(PAY_RULE_TYPES.map((t) => [t.key, t.label]));

export const EARNING_STATUS: Record<string, Label> = {
  pending: { label: "Pending", tone: "warning" },
  approved: { label: "Approved", tone: "info" },
  paid: { label: "Paid", tone: "success" },
  void: { label: "Void", tone: "neutral" },
};
export const STATEMENT_STATUS: Record<string, Label> = {
  draft: { label: "Draft", tone: "warning" },
  approved: { label: "Approved", tone: "info" },
  paid: { label: "Paid", tone: "success" },
};

/** Receipt files the payment form accepts (the storage bucket allows the same). */
export const RECEIPT_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};
export const RECEIPT_MAX_MB = 10;

/** "2026-12" → first day of that month; anything else → null. */
export function monthStart(v: string | undefined | null): string | null {
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? `${v}-01` : null;
}
export function monthLabel(ymd: string) {
  const [y, m] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString("en-MY", { month: "long", year: "numeric", timeZone: "UTC" });
}
export function shiftMonth(ym: string, by: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
