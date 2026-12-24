import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { guess, parseAmount, parseCsv, parseDate, toStatement } from "@/lib/csv";
import { addDays, addMonths, isDate, isoToLocal, localToIso, period } from "@/lib/dates";
import { addSen, amount, fromSen, lineSen, rm, toSen } from "@/lib/money";
import { OPS, fieldErrors } from "@/lib/ops";
import { friendly } from "@/lib/errors";
import { bottomNav, navFor } from "@/lib/nav";
import { safeNext } from "@/lib/auth/access";
import { PdfPage, fit, pdfDocument, textWidth, wrap } from "@/lib/pdf";
import { reportCsv, reportXlsx } from "@/lib/xlsx";
import { einvoiceGaps, einvoiceProvider, receiptExtractor } from "@/lib/integrations";
import type { Report } from "@/lib/reports";
import { z } from "zod";

describe("money", () => {
  it("counts in whole sen", () => { expect(toSen("1,234.50")).toBe(123450); expect(toSen("0.1")! + toSen("0.2")!).toBe(30); expect(toSen("-5")).toBe(-500); expect(fromSen(5)).toBe("0.05"); expect(fromSen(-123450)).toBe("-1234.50"); });
  it("refuses what is not an amount", () => { for (const v of ["", "abc", "1.234", "1e5", "12..5"]) expect(toSen(v)).toBeNull(); });
  it("adds and multiplies without drift", () => { expect(addSen(Array(10).fill("0.10"))).toBe(100); expect(lineSen("3", "33.33", "0.99")).toBe(9900); expect(lineSen("2.5", "10.01")).toBe(2503); });
  it("writes Ringgit", () => { expect(rm("1234.5")).toBe("RM 1,234.50"); expect(rm(-50)).toMatch(/-RM 50\.00|RM -50\.00/); expect(amount(0)).toBe("0.00"); });
});
describe("dates", () => {
  const now = "2026-12-24";
  it("knows the periods", () => { expect(period("month", undefined, undefined, 1, now)).toMatchObject({ from: "2026-12-01" }); });
  it("uses the financial year", () => { expect(period("year", undefined, undefined, 7, now).from).toBe("2026-07-01"); expect(period("year", undefined, undefined, 7, "2026-03-05").from).toBe("2025-07-01"); });
  it("handles month ends and leap years", () => { expect(addMonths("2026-01-31", 1), "gives the first day of the month").toBe("2026-02-01"); expect(addMonths("2026-01-15", -1)).toBe("2025-12-01"); expect(period("last_month", undefined, undefined, 1, "2028-03-31")).toMatchObject({ from: "2028-02-01", to: "2028-02-29" }); expect(addDays("2028-02-28", 1)).toBe("2028-02-29"); expect(isDate("2026-02-30")).toBe(false); });
  it("keeps Malaysian time", () => { expect(localToIso("2026-12-24T09:30")).toBe("2026-12-24T01:30:00.000Z"); expect(isoToLocal("2026-12-23T17:00:00Z")).toBe("2026-12-24T01:00"); });
});
describe("bank statements", () => {
  it("reads quotes, separators and blank lines", () => { expect(parseCsv('a,"b, ""x""",c\r\n\r\n1,2,3')).toEqual([["a", 'b, "x"', "c"], ["1", "2", "3"]]); expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]); });
  it("reads the day first", () => { expect(parseDate("05/03/2026")).toBe("2026-03-05"); expect(parseDate("5 Mar 26")).toBe("2026-03-05"); expect(parseDate("2026-03-05")).toBe("2026-03-05"); expect(parseDate("31/02/2026")).toBeNull(); expect(parseDate("Total")).toBeNull(); });
  it("reads signs", () => { expect(parseAmount("RM 1,234.50")).toBe(123450); expect(parseAmount("(35.00)")).toBe(-3500); expect(parseAmount("35.00-")).toBe(-3500); expect(parseAmount("20.00 DR")).toBe(-2000); expect(parseAmount("20.00 CR")).toBe(2000); expect(parseAmount("")).toBeNull(); });
  it("finds the columns, with title lines above", () => {
    const rows = parseCsv("Maybank\nAccount,514\nTransaction Date,Description,Withdrawal,Deposit,Balance\n01/12/2026,PETROL,100.00,,900\n02/12/2026,DUITNOW,,250.00,1150\nTotal,,100.00,250.00,\n"), g = guess(rows), s = toStatement(rows, g.header, g.cols);
    expect(s.rows).toHaveLength(2); expect(s.skipped).toBe(1); expect(s.rows[0]).toMatchObject({ date: "2026-12-01", debit: "100.00", credit: "" }); expect(s.rows[1]).toMatchObject({ credit: "250.00", debit: "" });
  });
  it("reads one signed amount column", () => { const rows = parseCsv("Date,Details,Amount\n01/12/2026,A,-10.00\n02/12/2026,B,20.00"), g = guess(rows), s = toStatement(rows, g.header, g.cols); expect(s.rows.map((r) => [r.debit, r.credit])).toEqual([["10.00", ""], ["", "20.00"]]); });
});
describe("what the browser may send", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("drops unknown fields and cleans amounts", () => { const r = OPS.record_transaction.schema.parse({ type: "drawing", amount: "1,500.00", date: "2026-12-24", bank_account_id: id, is_admin: true }) as Record<string, unknown>; expect(r.amount).toBe("1500.00"); expect(r).not.toHaveProperty("is_admin"); });
  it("refuses zero, negative and strange amounts", () => { for (const amount of ["0", "-5", "abc", "1.999", ""]) expect(OPS.record_transaction.schema.safeParse({ type: "drawing", amount, date: "2026-12-24", bank_account_id: id }).success).toBe(false); });
  it("names the field that is wrong", () => { const r = OPS.record_transaction.schema.safeParse({ type: "drawing", amount: "", date: "2026-12-24", bank_account_id: id }); expect(r.success).toBe(false); if (!r.success) expect(Object.keys(fieldErrors(r.error as z.ZodError))).toContain("amount"); });
  it("every money-moving operation needs a one-time key", () => { for (const k of ["create_sale", "create_purchase", "create_expense", "receive_payment", "pay_supplier", "record_refund", "create_journal", "reverse_transaction", "record_transaction", "sell_package", "create_lesson", "adjust_stock"] as const) expect(OPS[k].key, k).toBe(true); });
});
describe("safety", () => {
  it("shows business messages and hides database details", () => { expect(friendly({ code: "P0001", message: "Not enough stock." }, "x")).toBe("Not enough stock."); const log = vi.spyOn(console, "error").mockImplementation(() => {}); expect(friendly({ code: "42P01", message: 'relation "secret" does not exist' }, "x")).not.toMatch(/secret|relation/); log.mockRestore(); });
  it("never redirects to another site after sign-in", () => { for (const v of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", null]) expect(safeNext(v)).toMatch(/^\/(?![/\\])/); expect(safeNext("/invoices?x=1")).toBe("/invoices?x=1"); });
  it("the menu follows the permissions", () => { const coach = { permissions: ["dashboard.view", "coaching.view", "coaching.record", "coaching.payments"] }; const h = navFor(coach).map((n) => n.href); expect(h).toContain("/coaching"); for (const x of ["/accounting", "/banking", "/team", "/settings"]) expect(h).not.toContain(x); expect(bottomNav(coach).length).toBeLessThanOrEqual(4); });
  it("does not pretend to be connected to MyInvois or a receipt reader", () => { expect(einvoiceProvider).toBeNull(); expect(receiptExtractor).toBeNull(); expect(einvoiceGaps({ legal_name: "X" }).seller).toContain("Tax number (TIN)"); });
});
describe("files", () => {
  const r: Report = { slug: "x", title: "Test", when: "2026", scope: "All", from: "2026-01-01", to: "2026-12-31", notes: [], sections: [{ title: "", cols: [{ label: "Name", kind: "text" }, { label: "Amount", kind: "money" }], rows: [{ cells: ['=HYPERLINK("http://evil")', "12.30"] }, { cells: ["-2+3", "1.00"] }] }] } as unknown as Report;
  it("exported text can never run as a formula", () => { const csv = reportCsv(r, "Biz"); for (const l of csv.split(/\r?\n/)) expect(l).not.toMatch(/^"?[=+@-]/); const x = reportXlsx(r, "Biz"); expect(x.subarray(0, 2).toString()).toBe("PK"); expect(x.toString("latin1")).not.toContain("<f>"); });
  it("writes a valid PDF and never overflows a column", () => { const p = new PdfPage(); p.text(10, 20, "Résumé (RM) \\ test"); const d = Buffer.from(pdfDocument([p, new PdfPage(true)], "T")).toString("latin1"); expect(d.startsWith("%PDF-")).toBe(true); expect(d.trimEnd().endsWith("%%EOF")).toBe(true); const at = Number(d.match(/startxref\s+(\d+)/)![1]); expect(d.slice(at, at + 4)).toBe("xref"); expect(textWidth(fit("A very long description of a golf club", 80, 9), 9)).toBeLessThanOrEqual(80); for (const l of wrap("one two three four five sixsevenseveneightninetenelevenlong", 60, 9)) expect(textWidth(l, 9)).toBeLessThanOrEqual(61); });
});
