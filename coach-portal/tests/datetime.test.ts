import { describe, expect, it } from "vitest";
import { addDays, dayOf, isDateString, weekdayOf, weekStart, zonedToUtc } from "@/lib/datetime";

describe("calendar helpers", () => {
  it("validates date strings strictly", () => {
    expect(isDateString("2026-12-18")).toBe(true);
    for (const bad of ["2026-13-01", "2026-02-30", "26-12-18", "2026-12-18T00:00", "", null, 5]) expect(isDateString(bad)).toBe(false);
  });
  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });
  it("finds Monday-based weeks", () => {
    expect(weekdayOf("2026-12-18")).toBe(5); // Friday
    expect(weekStart("2026-12-18")).toBe("2026-12-14");
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday belongs to the week before
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
  });
  it("converts Kuala Lumpur wall-clock time to UTC (+08:00, no DST)", () => {
    expect(zonedToUtc("2026-12-18", "09:00", "Asia/Kuala_Lumpur").toISOString()).toBe("2026-12-18T01:00:00.000Z");
    expect(zonedToUtc("2026-12-18", "00:00", "Asia/Kuala_Lumpur").toISOString()).toBe("2026-12-17T16:00:00.000Z");
  });
  it("handles a DST zone on both sides of a change", () => {
    expect(zonedToUtc("2026-07-01", "12:00", "America/New_York").toISOString()).toBe("2026-07-01T16:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "12:00", "America/New_York").toISOString()).toBe("2026-12-01T17:00:00.000Z");
  });
  it("puts late-evening UTC on the next KL day", () => {
    expect(dayOf("2026-12-17T17:00:00Z")).toBe("2026-12-18");
    expect(dayOf("2026-12-17T15:59:00Z")).toBe("2026-12-17");
  });
});
