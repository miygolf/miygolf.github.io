import { describe, expect, it } from "vitest";
import { adjustSchema, assignSchema, packageSchema, paymentSchema, settleSchema } from "@/lib/packages/schemas";
import { packageState } from "@/components/packages/package-summary";

const U = "3b9e1f0a-5c1d-4f6e-9a7b-2d8c4e6f1a02";

describe("package catalogue input", () => {
  const ok = { name: "5-lesson package", price: "1,250.00", totalCredits: "5", validityDays: "180" };
  it("converts ringgit to integer sen", () => expect(packageSchema.parse(ok).price).toBe(125000));
  it("allows a free package but not a fraction of a sen", () => {
    expect(packageSchema.safeParse({ ...ok, price: "0" }).success).toBe(true);
    expect(packageSchema.safeParse({ ...ok, price: "12.345" }).success).toBe(false);
  });
  it("bounds credits and validity", () => {
    for (const bad of [{ totalCredits: "0" }, { totalCredits: "1001" }, { totalCredits: "2.5" }, { validityDays: "0" }, { validityDays: "9999" }])
      expect(packageSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
  });
});

describe("assigning", () => {
  it("needs real ids and a real date", () => {
    expect(assignSchema.safeParse({ clientId: U, packageId: U }).success).toBe(true);
    expect(assignSchema.safeParse({ clientId: "x", packageId: U }).success).toBe(false);
    expect(assignSchema.safeParse({ clientId: U, packageId: U, purchasedAt: "2026-02-30" }).success).toBe(false);
  });
});

describe("credit adjustments", () => {
  it("accepts signed whole numbers and requires a reason", () => {
    expect(adjustSchema.parse({ clientPackageId: U, delta: "-1", reason: "Wrong booking" }).delta).toBe(-1);
    expect(adjustSchema.parse({ clientPackageId: U, delta: "+2", reason: "Goodwill lesson" }).delta).toBe(2);
    expect(adjustSchema.safeParse({ clientPackageId: U, delta: "1", reason: "" }).success).toBe(false);
  });
  it("rejects zero, decimals and huge values", () => {
    for (const d of ["0", "1.5", "abc", "5000", ""]) expect(adjustSchema.safeParse({ clientPackageId: U, delta: d, reason: "because" }).success).toBe(false);
  });
});

describe("payment input", () => {
  const ok = { clientId: U, amount: "250", received: "100", method: "cash" };
  it("parses amounts to sen and keeps optional fields null", () => {
    const p = paymentSchema.parse(ok);
    expect([p.amount, p.received, p.paidAt, p.reference, p.clientPackageId]).toEqual([25000, 10000, null, null, null]);
  });
  it("received can be zero or equal to the amount, but not above it", () => {
    expect(paymentSchema.safeParse({ ...ok, received: "0" }).success).toBe(true);
    expect(paymentSchema.safeParse({ ...ok, received: "250" }).success).toBe(true);
    expect(paymentSchema.safeParse({ ...ok, received: "250.01" }).success).toBe(false);
  });
  it("amount due must be positive; junk and unknown methods are refused", () => {
    expect(paymentSchema.safeParse({ ...ok, amount: "0" }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...ok, amount: "-5" }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...ok, amount: "1e3" }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...ok, method: "bitcoin" }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...ok, clientPackageId: "nope" }).success).toBe(false);
  });
  it("never ends up 'bank verified': there is no such field to set", () => {
    expect(Object.keys(paymentSchema.parse({ ...ok, source: "bank_verified", status: "paid" }))).not.toContain("source");
  });
  it("extra amount must be positive", () => {
    expect(settleSchema.parse({ paymentId: U, additional: "50.50" }).additional).toBe(5050);
    expect(settleSchema.safeParse({ paymentId: U, additional: "0" }).success).toBe(false);
  });
});

describe("packageState", () => {
  const base = { id: "a", name: "x", status: "active", total_credits: 5, reserved_credits: 0, used_credits: 0, purchased_at: "2026-01-01T00:00:00Z", expires_at: null };
  const now = new Date("2026-12-18T00:00:00Z");
  it("classifies packages", () => {
    expect(packageState(base, now)).toBe("active");
    expect(packageState({ ...base, expires_at: "2026-12-01T00:00:00Z" }, now)).toBe("expired");
    expect(packageState({ ...base, status: "cancelled" }, now)).toBe("cancelled");
    expect(packageState({ ...base, used_credits: 5 }, now)).toBe("used_up");
    expect(packageState({ ...base, used_credits: 4, reserved_credits: 1 }, now)).toBe("active"); // last credit still booked
  });
});
