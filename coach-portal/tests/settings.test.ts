import { describe, expect, it } from "vitest";
import { bookingRulesSchema, exceptionSchema, lessonTypeSchema } from "@/lib/settings/schemas";

const U = "3b9e1f0a-5c1d-4f6e-9a7b-2d8c4e6f1a02";
describe("lesson type price", () => {
  const base = { name: "Private", durationMinutes: "60" };
  it("parses ringgit text to integer sen", () => {
    expect(lessonTypeSchema.parse({ ...base, price: "250" }).price).toBe(25000);
    expect(lessonTypeSchema.parse({ ...base, price: "RM 1,250.50" }).price).toBe(125050);
    expect(lessonTypeSchema.parse({ ...base, price: "" }).price).toBe(0);
  });
  it("rejects fractions of a sen, negatives and junk", () => {
    for (const p of ["1.234", "-5", "abc", "1e3"]) expect(lessonTypeSchema.safeParse({ ...base, price: p }).success).toBe(false);
  });
  it("bounds the length", () => {
    expect(lessonTypeSchema.safeParse({ ...base, durationMinutes: "5", price: "1" }).success).toBe(false);
    expect(lessonTypeSchema.safeParse({ ...base, durationMinutes: "600", price: "1" }).success).toBe(false);
  });
});

describe("booking rules", () => {
  const ok = { displayName: "Iqbal", defaultDurationMinutes: "60", bufferMinutes: "30", minAdvanceHours: "12", cancellationNoticeHours: "24", defaultBookingMode: "approval" };
  it("parses numbers from form text", () => expect(bookingRulesSchema.parse(ok).bufferMinutes).toBe(30));
  it("rejects out-of-range and non-numeric values", () => {
    expect(bookingRulesSchema.safeParse({ ...ok, bufferMinutes: "-1" }).success).toBe(false);
    expect(bookingRulesSchema.safeParse({ ...ok, minAdvanceHours: "99999" }).success).toBe(false);
    expect(bookingRulesSchema.safeParse({ ...ok, bufferMinutes: "1.5" }).success).toBe(false);
    expect(bookingRulesSchema.safeParse({ ...ok, defaultBookingMode: "auto" }).success).toBe(false);
  });
});

describe("exceptions", () => {
  const day = { kind: "blocked", locationId: "", startDate: "2026-12-25", endDate: "2026-12-25", allDay: true, bookingMode: "approval" };
  it("a whole-day block for all locations is valid", () => expect(exceptionSchema.safeParse(day).success).toBe(true));
  it("end date before start date is refused", () => expect(exceptionSchema.safeParse({ ...day, endDate: "2026-12-24" }).success).toBe(false));
  it("timed blocks need valid, ordered times", () => {
    const timed = { ...day, allDay: false, startTime: "09:00", endTime: "12:00" };
    expect(exceptionSchema.safeParse(timed).success).toBe(true);
    expect(exceptionSchema.safeParse({ ...timed, endTime: "08:00" }).success).toBe(false);
    expect(exceptionSchema.safeParse({ ...timed, startTime: "" }).success).toBe(false);
  });
  it("extra time must name a location and have times", () => {
    expect(exceptionSchema.safeParse({ ...day, kind: "extra", allDay: false, startTime: "09:00", endTime: "11:00" }).success).toBe(false);
    expect(exceptionSchema.safeParse({ ...day, kind: "extra", locationId: U, allDay: false, startTime: "09:00", endTime: "11:00" }).success).toBe(true);
    expect(exceptionSchema.safeParse({ ...day, kind: "extra", locationId: U }).success).toBe(false);
  });
  it("rejects impossible dates", () => expect(exceptionSchema.safeParse({ ...day, startDate: "2026-02-30" }).success).toBe(false));
});
