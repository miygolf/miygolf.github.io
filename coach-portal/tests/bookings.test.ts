import { describe, expect, it } from "vitest";
import { bookSlotSchema, changeRequestSchema, coachBookSchema } from "@/lib/bookings/schemas";
import { creditsFor, groupSlotsByDay } from "@/lib/bookings/slots";
import { addAvailabilityCheck } from "./helpers/settings";

const U = "3b9e1f0a-5c1d-4f6e-9a7b-2d8c4e6f1a02";
const slot = (iso: string, mode: "instant" | "approval" = "approval") => ({ startsAt: iso, endsAt: iso, mode });

describe("groupSlotsByDay", () => {
  it("groups by Kuala Lumpur day, not UTC day, and sorts", () => {
    const m = groupSlotsByDay([slot("2026-12-18T17:00:00Z"), slot("2026-12-18T01:00:00Z"), slot("2026-12-18T02:00:00Z")]);
    expect([...m.keys()]).toEqual(["2026-12-18", "2026-12-19"]);
    expect(m.get("2026-12-18")?.map((s) => s.startsAt)).toEqual(["2026-12-18T01:00:00Z", "2026-12-18T02:00:00Z"]);
  });
  it("handles no slots", () => expect(groupSlotsByDay([]).size).toBe(0));
});

describe("creditsFor", () => {
  const base = { total_credits: 5, reserved_credits: 1, used_credits: 2, expires_at: null, status: "active" };
  it("counts what is left", () => expect(creditsFor([base])).toBe(2));
  it("ignores expired, cancelled and exhausted packages", () => {
    const now = new Date("2026-12-18T00:00:00Z");
    expect(creditsFor([{ ...base, expires_at: "2026-12-01T00:00:00Z" }, { ...base, status: "cancelled" }, { ...base, used_credits: 4 }], now)).toBe(0);
  });
  it("never goes negative", () => expect(creditsFor([{ ...base, used_credits: 9 }])).toBe(0));
});

describe("booking input validation", () => {
  const ok = { lessonTypeId: U, locationId: U, startsAt: "2026-12-20T02:00:00+08:00" };
  it("normalises the time to UTC and defaults to pay-per-lesson", () => {
    const p = bookSlotSchema.parse({ ...ok, notes: "  left-handed  " });
    expect(p.startsAt).toBe("2026-12-19T18:00:00.000Z");
    expect(p.paymentMode).toBe("pay_per_lesson");
    expect(p.notes).toBe("left-handed");
  });
  it("rejects bad ids, times and payment modes", () => {
    expect(bookSlotSchema.safeParse({ ...ok, lessonTypeId: "x" }).success).toBe(false);
    expect(bookSlotSchema.safeParse({ ...ok, startsAt: "tomorrow" }).success).toBe(false);
    expect(bookSlotSchema.safeParse({ ...ok, paymentMode: "free" }).success).toBe(false);
    expect(bookSlotSchema.safeParse({ ...ok, notes: "x".repeat(1001) }).success).toBe(false);
  });
  it("a client payload cannot smuggle a client id past the client schema", () => {
    expect(Object.keys(bookSlotSchema.parse({ ...ok, clientId: U }))).not.toContain("clientId");
    expect(coachBookSchema.safeParse(ok).success).toBe(false); // coach must name the client
  });
  it("reschedule requests need a kind from the allowed list", () => {
    expect(changeRequestSchema.safeParse({ bookingId: U, kind: "delete" }).success).toBe(false);
    expect(changeRequestSchema.safeParse({ bookingId: U, kind: "cancel" }).success).toBe(true);
  });
});

describe("availability and exception input", () => {
  it("accepts a normal weekly window", () => expect(addAvailabilityCheck({ locationId: U, weekdays: [1, 3], startTime: "09:00", endTime: "12:00", bookingMode: "instant" }).ok).toBe(true));
  it("rejects end before start, no days, bad times", () => {
    expect(addAvailabilityCheck({ locationId: U, weekdays: [1], startTime: "12:00", endTime: "09:00", bookingMode: "instant" }).ok).toBe(false);
    expect(addAvailabilityCheck({ locationId: U, weekdays: [], startTime: "09:00", endTime: "10:00", bookingMode: "instant" }).ok).toBe(false);
    expect(addAvailabilityCheck({ locationId: U, weekdays: [8], startTime: "09:00", endTime: "10:00", bookingMode: "instant" }).ok).toBe(false);
    expect(addAvailabilityCheck({ locationId: U, weekdays: [1], startTime: "9am", endTime: "10:00", bookingMode: "instant" }).ok).toBe(false);
  });
});
