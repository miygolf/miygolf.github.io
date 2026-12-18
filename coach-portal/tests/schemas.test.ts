import { describe, expect, it } from "vitest";
import { clientStatusSchema, forgotPasswordSchema, loginSchema, passwordRule, registerSchema, resetPasswordSchema } from "@/lib/auth/schemas";

const valid = { fullName: "Alice Tan", email: "  Alice@Example.COM ", phone: "+60 12-345 6789", password: "Birdie2026", confirmPassword: "Birdie2026" };

describe("registerSchema", () => {
  it("accepts a valid registration and normalises the email", () => {
    const r = registerSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.email).toBe("alice@example.com");
  });
  it("treats phone as optional", () => {
    const r = registerSchema.safeParse({ ...valid, phone: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.phone).toBeUndefined();
  });
  it("rejects bad phone numbers", () => expect(registerSchema.safeParse({ ...valid, phone: "call me" }).success).toBe(false));
  it("rejects mismatched passwords on the confirm field", () => {
    const r = registerSchema.safeParse({ ...valid, confirmPassword: "Different1" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.path).toEqual(["confirmPassword"]);
  });
  it("rejects short names and invalid emails", () => {
    expect(registerSchema.safeParse({ ...valid, fullName: "A" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, email: "not-an-email" }).success).toBe(false);
  });
  it("does not let a role be smuggled in: unknown keys are dropped", () => {
    const r = registerSchema.safeParse({ ...valid, role: "coach", status: "active" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).not.toHaveProperty("role");
  });
});

describe("passwordRule", () => {
  it.each(["short1", "allletterspassword", "1234567890", "x".repeat(73) + "1"])("rejects %s", (p) => expect(passwordRule.safeParse(p).success).toBe(false));
  it("accepts a letter+number password of 8-72 chars", () => expect(passwordRule.safeParse("Fairway99").success).toBe(true));
});

describe("other auth schemas", () => {
  it("login requires both fields", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
  });
  it("forgot-password requires a valid email", () => {
    expect(forgotPasswordSchema.safeParse({ email: "nope" }).success).toBe(false);
    expect(forgotPasswordSchema.safeParse({ email: "a@b.co" }).success).toBe(true);
  });
  it("reset-password enforces the same rules and confirmation", () => {
    expect(resetPasswordSchema.safeParse({ password: "Fairway99", confirmPassword: "Fairway98" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ password: "Fairway99", confirmPassword: "Fairway99" }).success).toBe(true);
  });
});

describe("clientStatusSchema", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("allows only the coach-settable statuses", () => {
    for (const status of ["active", "rejected", "suspended"]) expect(clientStatusSchema.safeParse({ clientId: id, status }).success).toBe(true);
  });
  it("never allows setting pending or arbitrary values", () => {
    expect(clientStatusSchema.safeParse({ clientId: id, status: "pending" }).success).toBe(false);
    expect(clientStatusSchema.safeParse({ clientId: id, status: "coach" }).success).toBe(false);
  });
  it("requires a uuid", () => expect(clientStatusSchema.safeParse({ clientId: "1; drop table", status: "active" }).success).toBe(false));
});
