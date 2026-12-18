import { z } from "zod";

const uuid = z.uuid("Invalid selection");
const isoInstant = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v)), "Choose a valid time").transform((v) => new Date(v).toISOString());
const note = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional().transform((v) => (v ? v : null));
export const PAYMENT_MODES = ["pay_per_lesson", "package"] as const;

export const bookSlotSchema = z.object({
  lessonTypeId: uuid,
  locationId: uuid,
  startsAt: isoInstant,
  paymentMode: z.enum(PAYMENT_MODES).default("pay_per_lesson"),
  notes: note(1000),
});
export type BookSlotInput = z.input<typeof bookSlotSchema>;

export const coachBookSchema = bookSlotSchema.extend({ clientId: uuid });
export type CoachBookInput = z.input<typeof coachBookSchema>;

export const reasonSchema = z.object({ bookingId: uuid, reason: note(500) });
export const confirmSchema = z.object({ bookingId: uuid, paymentMode: z.enum(PAYMENT_MODES).optional() });
export const cancelSchema = z.object({ bookingId: uuid, reason: note(500), forfeitCredit: z.boolean().default(false) });
export const outcomeSchema = z.object({ bookingId: uuid, outcome: z.enum(["completed", "no_show"]) });
export const rescheduleSchema = z.object({ bookingId: uuid, newStart: isoInstant });
export const changeRequestSchema = z.object({ bookingId: uuid, kind: z.enum(["cancel", "reschedule"]), note: note(500), requestedStart: isoInstant.optional() });

export const slotQuerySchema = z.object({ locationId: uuid, lessonTypeId: uuid, from: z.string(), to: z.string() });
