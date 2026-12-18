import { z } from "zod";
import { isDateString } from "@/lib/datetime";
import { parseMYRToSen } from "@/lib/money";

const uuid = z.uuid();
const text = (label: string, min: number, max: number) => z.string().trim().min(min, `Enter ${label}`).max(max, `${label} is too long`);
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional().transform((v) => (v ? v : null));
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:00)?$/, "Use a time like 09:00").transform((v) => v.slice(0, 5));
const int = (label: string, min: number, max: number) =>
  z.string().trim().regex(/^\d+$/, `${label} must be a whole number`).transform(Number).refine((n) => n >= min && n <= max, `${label} must be between ${min} and ${max}`);

export const BOOKING_MODE_VALUES = ["instant", "approval"] as const;
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const bookingRulesSchema = z.object({
  displayName: text("a display name", 1, 120),
  contactPhone: optionalText(30),
  defaultDurationMinutes: int("Lesson length", 15, 480),
  bufferMinutes: int("Buffer", 0, 240),
  minAdvanceHours: int("Minimum notice", 0, 720),
  cancellationNoticeHours: int("Cancellation notice", 0, 720),
  defaultBookingMode: z.enum(BOOKING_MODE_VALUES),
});
export type BookingRulesInput = z.input<typeof bookingRulesSchema>;

export const locationSchema = z.object({ name: text("a name", 1, 120), address: optionalText(400), notes: optionalText(1000) });
export type LocationInput = z.input<typeof locationSchema>;

export const lessonTypeSchema = z.object({
  name: text("a name", 1, 120),
  description: optionalText(1000),
  durationMinutes: int("Length", 15, 480),
  price: z.string().trim().transform((v, ctx) => {
    const sen = parseMYRToSen(v === "" ? "0" : v);
    if (sen === null) { ctx.addIssue({ code: "custom", message: "Enter an amount like 250 or 250.00" }); return z.NEVER; }
    return sen;
  }),
});
export type LessonTypeInput = z.input<typeof lessonTypeSchema>;

export const availabilityRuleSchema = z
  .object({
    locationId: uuid,
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day").max(7),
    startTime: time,
    endTime: time,
    bookingMode: z.enum(BOOKING_MODE_VALUES),
  })
  .refine((v) => v.endTime > v.startTime, { path: ["endTime"], message: "The end must be after the start" });
export type AvailabilityRuleInput = z.input<typeof availabilityRuleSchema>;

export const exceptionSchema = z
  .object({
    kind: z.enum(["blocked", "extra"]),
    locationId: z.string().optional().transform((v) => (v ? v : null)),
    startDate: z.string().refine(isDateString, "Choose a date"),
    endDate: z.string().refine(isDateString, "Choose a date"),
    allDay: z.boolean(),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
    bookingMode: z.enum(BOOKING_MODE_VALUES),
    reason: optionalText(300),
  })
  .superRefine((v, ctx) => {
    if (v.locationId !== null && !uuid.safeParse(v.locationId).success) ctx.addIssue({ code: "custom", path: ["locationId"], message: "Choose a location" });
    if (v.kind === "extra" && v.locationId === null) ctx.addIssue({ code: "custom", path: ["locationId"], message: "Choose where the extra time is" });
    if (v.endDate < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "The end date is before the start" });
    if (v.kind === "extra" && v.allDay) ctx.addIssue({ code: "custom", path: ["allDay"], message: "Extra time needs start and end times" });
    if (!v.allDay) {
      if (!time.safeParse(v.startTime).success) ctx.addIssue({ code: "custom", path: ["startTime"], message: "Use a time like 09:00" });
      if (!time.safeParse(v.endTime).success) ctx.addIssue({ code: "custom", path: ["endTime"], message: "Use a time like 17:00" });
      else if (v.startDate === v.endDate && (v.endTime ?? "") <= (v.startTime ?? "")) ctx.addIssue({ code: "custom", path: ["endTime"], message: "The end must be after the start" });
    }
  });
export type ExceptionInput = z.input<typeof exceptionSchema>;
