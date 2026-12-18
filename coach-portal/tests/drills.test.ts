import { describe, expect, it } from "vitest";
import { assignDrillSchema, completeDrillSchema, DRILL_VIDEO_MAX_BYTES, drillSchema, prepareDrillVideoSchema } from "@/lib/drills/schemas";
import { notificationHref } from "@/lib/notifications/links";

const U = "3b9e1f0a-5c1d-4f6e-9a7b-2d8c4e6f1a02";

describe("drill input", () => {
  it("needs a name; blanks become null", () => {
    expect(drillSchema.safeParse({ title: "  " }).success).toBe(false);
    const ok = drillSchema.parse({ title: " Gate drill ", description: " ", repetitions: "", durationMinutes: "" });
    expect(ok).toMatchObject({ title: "Gate drill", description: null, repetitions: null, durationMinutes: null });
  });
  it("bounds repetitions and minutes to whole numbers", () => {
    expect(drillSchema.parse({ title: "x", repetitions: "20", durationMinutes: "10" })).toMatchObject({ repetitions: 20, durationMinutes: 10 });
    for (const bad of [{ repetitions: "0" }, { repetitions: "10001" }, { repetitions: "2.5" }, { repetitions: "abc" }, { durationMinutes: "601" }, { durationMinutes: "-1" }])
      expect(drillSchema.safeParse({ title: "x", ...bad }).success).toBe(false);
  });
  it("limits long text", () => {
    expect(drillSchema.safeParse({ title: "x".repeat(161) }).success).toBe(false);
    expect(drillSchema.safeParse({ title: "x", instructions: "y".repeat(5001) }).success).toBe(false);
  });
});

describe("assigning and completing", () => {
  it("needs real ids and a real optional date", () => {
    expect(assignDrillSchema.parse({ clientId: U, drillId: U }).dueDate).toBeNull();
    expect(assignDrillSchema.safeParse({ clientId: U, drillId: U, dueDate: "2026-12-31" }).success).toBe(true);
    expect(assignDrillSchema.safeParse({ clientId: U, drillId: U, dueDate: "2026-02-30" }).success).toBe(false);
    expect(assignDrillSchema.safeParse({ clientId: "", drillId: U }).success).toBe(false);
    expect(assignDrillSchema.safeParse({ clientId: U, drillId: U, coachNote: "x".repeat(1001) }).success).toBe(false);
  });
  it("feedback is optional and capped", () => {
    expect(completeDrillSchema.parse({ id: U }).feedback).toBeNull();
    expect(completeDrillSchema.safeParse({ id: U, feedback: "x".repeat(1001) }).success).toBe(false);
    expect(completeDrillSchema.safeParse({ id: "nope" }).success).toBe(false);
  });
});

describe("demo video upload", () => {
  it("video only, up to 200 MB", () => {
    expect(prepareDrillVideoSchema.safeParse({ drillId: U, mime: "video/mp4", size: DRILL_VIDEO_MAX_BYTES }).success).toBe(true);
    expect(prepareDrillVideoSchema.safeParse({ drillId: U, mime: "video/mp4", size: DRILL_VIDEO_MAX_BYTES + 1 }).success).toBe(false);
    expect(prepareDrillVideoSchema.safeParse({ drillId: U, mime: "image/jpeg", size: 10 }).success).toBe(false);
    expect(prepareDrillVideoSchema.safeParse({ drillId: U, mime: "text/html", size: 10 }).success).toBe(false);
  });
});

describe("notification links", () => {
  it("send each role to its own pages", () => {
    expect(notificationHref("client", "lesson", U)).toBe(`/app/lessons/${U}`);
    expect(notificationHref("coach", "lesson", U)).toBe(`/coach/lessons/${U}`);
    expect(notificationHref("client", "client_drill", U)).toBe(`/app/practice/${U}`);
    expect(notificationHref("coach", "client_drill", U)).toBe("/coach/drills?tab=done");
    expect(notificationHref("client", "booking", U)).toBe("/app/bookings");
    expect(notificationHref("coach", "client_package", U)).toBe(`/coach/packages/${U}`);
    expect(notificationHref("client", "client_package", U)).toBe("/app/packages");
  });
  it("unknown kinds have no link", () => {
    expect(notificationHref("client", null, null)).toBeNull();
    expect(notificationHref("client", "something_else", U)).toBeNull();
  });
});
