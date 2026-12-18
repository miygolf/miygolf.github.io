import { z } from "zod";
import { isDateString } from "@/lib/datetime";
import { parseMYRToSen } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/domain";

const uuid = z.uuid("Invalid selection");
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional().transform((v) => (v ? v : null));
const wholeNumber = (label: string, min: number, max: number) =>
  z.string().trim().regex(/^\d+$/, `${label} must be a whole number`).transform(Number).refine((n) => n >= min && n <= max, `${label} must be between ${min} and ${max}`);
/** Ringgit typed as text -> integer sen. Never goes through floating point. */
const money = (label: string, { allowZero }: { allowZero: boolean }) =>
  z.string().trim().transform((v, ctx) => {
    const sen = parseMYRToSen(v);
    if (sen === null || (!allowZero && sen === 0)) {
      ctx.addIssue({ code: "custom", message: allowZero ? `${label}: enter an amount like 250 or 250.00` : `${label} must be more than zero (like 250 or 250.00)` });
      return z.NEVER;
    }
    return sen;
  });
const optionalDate = z.string().trim().optional().transform((v, ctx) => {
  if (!v) return null;
  if (!isDateString(v)) { ctx.addIssue({ code: "custom", message: "Choose a valid date" }); return z.NEVER; }
  return v;
});

export const packageSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120, "Name is too long"),
  description: optionalText(1000),
  price: money("Price", { allowZero: true }),
  totalCredits: wholeNumber("Lessons", 1, 1000),
  validityDays: wholeNumber("Validity", 1, 3650),
});
export type PackageInput = z.input<typeof packageSchema>;

export const assignSchema = z.object({ clientId: uuid, packageId: uuid, purchasedAt: optionalDate });
export type AssignInput = z.input<typeof assignSchema>;

export const adjustSchema = z.object({
  clientPackageId: uuid,
  delta: z.string().trim().regex(/^[+-]?\d+$/, "Enter a whole number like 1 or -1").transform(Number)
    .refine((n) => n !== 0, "The change cannot be zero").refine((n) => Math.abs(n) <= 1000, "That is too large"),
  reason: z.string().trim().min(3, "Explain the change (it is kept in the ledger)").max(300, "Keep the reason under 300 characters"),
});
export type AdjustInput = z.input<typeof adjustSchema>;

export const paymentSchema = z
  .object({
    clientId: uuid,
    amount: money("Amount due", { allowZero: false }),
    received: money("Amount received", { allowZero: true }),
    method: z.enum(PAYMENT_METHODS),
    paidAt: optionalDate,
    reference: optionalText(120),
    notes: optionalText(1000),
    clientPackageId: z.string().optional().transform((v) => (v ? v : null)),
    bookingId: z.string().optional().transform((v) => (v ? v : null)),
  })
  .superRefine((v, ctx) => {
    if (v.received > v.amount) ctx.addIssue({ code: "custom", path: ["received"], message: "Received cannot be more than the amount due" });
    if (v.clientPackageId !== null && !uuid.safeParse(v.clientPackageId).success) ctx.addIssue({ code: "custom", path: ["clientPackageId"], message: "Invalid package" });
    if (v.bookingId !== null && !uuid.safeParse(v.bookingId).success) ctx.addIssue({ code: "custom", path: ["bookingId"], message: "Invalid booking" });
  });
export type PaymentInput = z.input<typeof paymentSchema>;

export const settleSchema = z.object({ paymentId: uuid, additional: money("Amount", { allowZero: false }), paidAt: optionalDate });
export type SettleInput = z.input<typeof settleSchema>;
export const refundSchema = z.object({ paymentId: uuid, note: optionalText(300) });
export const cancelPackageSchema = z.object({ clientPackageId: uuid, reason: optionalText(300) });

export const METHOD_LABEL: Record<(typeof PAYMENT_METHODS)[number], string> = { cash: "Cash", bank_transfer: "Bank transfer", other: "Other" };
