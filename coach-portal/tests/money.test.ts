import { describe, expect, it } from "vitest";
import { availableCredits, formatMYR, parseMYRToSen } from "@/lib/money";
import { BOOKING_STATUSES, canTransition, friendlyDbError } from "@/lib/domain";

describe("formatMYR", () => {
  it.each([[0, "RM 0.00"], [5, "RM 0.05"], [100, "RM 1.00"], [25000, "RM 250.00"], [125000, "RM 1,250.00"], [123456789, "RM 1,234,567.89"], [-250, "-RM 2.50"]])("%i sen -> %s", (sen, out) => expect(formatMYR(sen)).toBe(out));
  it("refuses fractional sen", () => expect(() => formatMYR(10.5)).toThrow(RangeError));
});

describe("parseMYRToSen (exact, no floats)", () => {
  it.each([["250", 25000], ["250.5", 25050], ["250.05", 25005], ["1,250.00", 125000], ["RM 220", 22000], ["rm220.10", 22010], ["0.1", 10], ["0.30", 30], ["  19.99 ", 1999]])("%j -> %i", (txt, sen) => expect(parseMYRToSen(txt)).toBe(sen));
  it.each(["", "abc", "-5", "1.234", "1e3", "12.", ".5", "1 000", "RM", "NaN", "Infinity", "1,25,0.0.0", "9999999999"])("rejects %j", (txt) => expect(parseMYRToSen(txt)).toBeNull());
  it("has no floating point drift (0.1 + 0.2 = 0.30)", () => expect((parseMYRToSen("0.1") ?? 0) + (parseMYRToSen("0.2") ?? 0)).toBe(parseMYRToSen("0.3")));
  it("round-trips through formatMYR", () => expect(parseMYRToSen(formatMYR(123456))).toBe(123456));
});

describe("availableCredits", () => {
  it("subtracts reserved and used", () => expect(availableCredits({ total_credits: 5, reserved_credits: 1, used_credits: 2 })).toBe(2));
  it("never goes negative", () => expect(availableCredits({ total_credits: 1, reserved_credits: 1, used_credits: 1 })).toBe(0));
});

describe("booking status transitions", () => {
  it("allows the documented moves", () => {
    expect(canTransition("pending", "confirmed")).toBe(true);
    expect(canTransition("pending", "rejected")).toBe(true);
    expect(canTransition("confirmed", "completed")).toBe(true);
    expect(canTransition("confirmed", "no_show")).toBe(true);
    expect(canTransition("confirmed", "cancelled")).toBe(true);
  });
  it("blocks everything out of a final state", () => {
    for (const final of ["completed", "cancelled", "rejected", "no_show"] as const)
      for (const to of BOOKING_STATUSES) expect(canTransition(final, to)).toBe(false);
  });
  it("blocks skipping steps", () => {
    expect(canTransition("pending", "completed")).toBe(false);
    expect(canTransition("confirmed", "pending")).toBe(false);
    expect(canTransition("confirmed", "rejected")).toBe(false);
  });
});

describe("friendlyDbError", () => {
  it("maps known codes", () => expect(friendlyDbError("slot_unavailable: that time was just taken")).toMatch(/no longer available/));
  it("never leaks raw database text", () => expect(friendlyDbError('duplicate key value violates unique constraint "x"')).toBe("Something went wrong. Please try again."));
});
