import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/data", () => ({}));
import { earlier } from "@/lib/reports";
import { monthEnd } from "@/lib/dates";
import { OPS } from "@/lib/ops";
import { pace, weeks, type PlanEvent } from "@/lib/plan";
import { hari, reminder } from "@/lib/remind";

const ev = (date: string, amount: string, kind: PlanEvent["kind"] = "expense"): PlanEvent => ({ date, amount, kind, id: date + amount, label: "", number: "" });
describe("money ahead", () => {
  it("adds up week by week and finds the lowest day", () => {
    // 1000.10 today. Day 0: -600.05, day 3: -500, day 5: +700, day 8: +50.  Lowest: day 3 = -99.95
    const r = weeks("2026-12-25", "2027-01-08", "1000.10", [ev("2027-01-02", "50"), ev("2026-12-28", "-500"), ev("2026-12-25", "-600.05"), ev("2026-12-30", "700")]);
    expect(r.weeks.map((w) => [w.start, w.end, w.in, w.out, w.balance])).toEqual([["2026-12-25", "2026-12-31", 700, 1100.05, 600.05], ["2027-01-01", "2027-01-07", 50, 0, 650.05], ["2027-01-08", "2027-01-08", 0, 0, 650.05]]);
    expect(r.low).toEqual({ date: "2026-12-28", balance: -99.95 });
  });
  it("takes everything of one day together", () => { expect(weeks("2026-12-25", "2026-12-31", "10", [ev("2026-12-26", "-100"), ev("2026-12-26", "100")]).low).toEqual({ date: "2026-12-25", balance: 10 }); });
  it("stays right without events and does not drift", () => { expect(weeks("2026-12-25", "2027-03-26", "5", []).weeks).toHaveLength(14); expect(weeks("2026-12-25", "2026-12-31", "0", Array.from({ length: 10 }, () => ev("2026-12-26", "0.10"))).weeks[0]!.balance).toBe(1); });
  it("compares with a target", () => { expect(pace("50", "200")).toBe(25); expect(pace("5", "0")).toBe(0); expect(pace("300", "200")).toBe(150); });
});
describe("comparing periods", () => {
  it("whole months stay whole months", () => { expect(earlier("2026-03-01", "2026-03-31", "before")).toEqual({ from: "2026-02-01", to: "2026-02-28" }); expect(earlier("2026-01-01", "2026-03-31", "before")).toEqual({ from: "2025-10-01", to: "2025-12-31" }); });
  it("a month that is not over is compared with the same days", () => { expect(earlier("2026-12-01", "2026-12-25", "before")).toEqual({ from: "2026-11-01", to: "2026-11-25" }); expect(earlier("2026-03-01", "2026-03-30", "before")).toEqual({ from: "2026-02-01", to: "2026-02-28" }); expect(earlier("2026-10-01", "2026-12-25", "before")).toEqual({ from: "2026-07-01", to: "2026-09-25" }); });
  it("other dates: the same number of days before", () => { expect(earlier("2026-12-10", "2026-12-16", "before")).toEqual({ from: "2026-12-03", to: "2026-12-09" }); });
  it("a year ago, also from a leap day", () => { expect(earlier("2028-02-01", "2028-02-29", "year")).toEqual({ from: "2027-02-01", to: "2027-02-28" }); });
  it("knows the last day of a month", () => { expect(monthEnd("2028-02-10")).toBe("2028-02-29"); expect(monthEnd("2026-12-01")).toBe("2026-12-31"); });
});
describe("reminders", () => {
  const one = { name: "Mei Ling", business: "Demo Golf", invoices: [{ number: "INV-1", due: "2026-08-02", balance: "525" }], total: "525.00", days: 53, pay: "Maybank 5141" };
  it("Malay and English, friendly and firm", () => {
    const ms = reminder({ ...one, lang: "ms", tone: "gentle" }); expect(ms).toContain("Hai Mei Ling,"); expect(ms).toContain("invois INV-1 sebanyak RM 525.00"); expect(ms).toContain("2 Ogos 2026, sudah lewat 53 hari"); expect(ms).toContain("Cara bayaran:\nMaybank 5141"); expect(ms).toContain("abaikan mesej ini");
    const en = reminder({ ...one, lang: "en", tone: "firm" }); expect(en).toContain("Demo Golf has not received payment for invoice INV-1 for RM 525.00"); expect(en).toContain("53 days ago"); expect(en).toContain("within 3 days");
  });
  it("not late yet: never says late", () => { for (const lang of ["ms", "en"] as const) expect(reminder({ ...one, days: 0, lang, tone: "gentle" })).not.toMatch(/lewat|ago/); });
  it("several invoices are listed, a long list is cut short, no empty payment line", () => {
    const l = Array.from({ length: 10 }, (_, i) => ({ number: `INV-${i + 1}`, due: "2026-12-01", balance: "10" })), t = reminder({ ...one, invoices: l, total: "100", pay: " ", lang: "en", tone: "gentle" });
    expect(t).toContain("10 invoices, RM 100.00 in total"); expect(t.match(/•/g)).toHaveLength(9); expect(t).toContain("and 2 more"); expect(t).not.toContain("How to pay");
  });
  it("writes Malay months", () => { expect(hari("2026-03-05")).toBe("5 Mac 2026"); expect(hari("2026-12-05")).toBe("5 Dis 2026"); });
});
describe("what the new forms may send", () => {
  const id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
  it("regular bills", () => { const ok = { name: "Rent", category_id: id, amount: "1,200", every_months: "1", next_due: "2027-01-01", pay: "later" }; expect(OPS.save_regular_bill.schema.parse({ ...ok, x: 1 })).toEqual({ ...ok, amount: "1200" }); for (const bad of [{ every_months: "5" }, { amount: "0" }, { next_due: "2027-02-30" }, { pay: "gift" }]) expect(OPS.save_regular_bill.schema.safeParse({ ...ok, ...bad }).success).toBe(false); expect(OPS.record_regular_bill.key, "a double tap records once").toBe(true); });
  it("targets and the reserve", () => { expect(OPS.save_targets.schema.safeParse({ items: [{ kind: "revenue", ref: id, amount: "" }] }).success).toBe(true); expect(OPS.save_targets.schema.safeParse({ items: [{ kind: "asset", ref: id, amount: "1" }] }).success).toBe(false); expect(OPS.save_plan.schema.safeParse({ tax_reserve_percent: "10.5", reserve_months: "1.5" }).success).toBe(true); expect(OPS.save_plan.schema.safeParse({ tax_reserve_percent: "ten", reserve_months: "1" }).success).toBe(false); });
});
