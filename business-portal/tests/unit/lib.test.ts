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
import { canAdd, cleanPhone, match, readPortal, startDay, studentFor, totals, type Person } from "@/lib/miy-portal";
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
describe("MIY portal backup", () => {
  const now = "2026-12-24", L = (studentId: string, date: string, more = {}) => ({ id: Math.random(), studentId, date, status: "done", fee: 250, packId: "", ...more });
  const pack = (id: string, studentId: string, price: number, paid: number, more = {}) => ({ id, studentId, name: "5 Lessons", size: 5, price, date: "2026-11-20", pays: paid ? [{ amt: paid, date: "2026-11-20" }] : [], adj: [], ...more });
  const read = (v: object) => { const r = readPortal(JSON.stringify({ students: [{ id: "a", name: "Aida" }], lessons: [], ...v }), now); if ("error" in r) throw new Error(r.error); return r.file; };
  const line = (v: object) => read(v).opening[0]?.lines[0];
  it("counts the lessons left, the money paid ahead and what is owed", () => {
    expect(line({ packs: [pack("p", "a", 1100, 1100)], lessons: [L("a", "2026-12-01", { packId: "p" }), L("a", "2026-12-08", { packId: "p", status: "noshow" }), L("a", "2026-12-30", { packId: "p", status: "booked" })] })).toMatchObject({ left: 3, of: 5, value: 66000, paidAhead: 66000, toPay: 0, owed: 0 });
    expect(line({ packs: [pack("p", "a", 1100, 550)], lessons: [L("a", "2026-12-01", { packId: "p" })] })).toMatchObject({ left: 4, value: 88000, paidAhead: 33000, toPay: 55000, owed: 0 });
    expect(line({ packs: [pack("p", "a", 1100, 100)], lessons: [L("a", "2026-12-01", { packId: "p" })] })).toMatchObject({ left: 4, value: 88000, paidAhead: 0, toPay: 88000, owed: 0 });
    expect(read({ packs: [pack("p", "a", 1100, 100)], lessons: [L("a", "2026-12-01", { packId: "p" })] }).opening[0]!.lines).toMatchObject([{ ref: "pack:p", left: 4 }, { ref: "pack:p:owed", left: 0, value: 0, owed: 12000 }]);
    expect(line({ packs: [pack("p", "a", 1000, 0, { size: 1 })], lessons: [L("a", "2026-12-01", { packId: "p" })] })).toMatchObject({ left: 0, owed: 100000 });
  });
  it("knows refunds, extra lessons, long lessons, stopped, void and expired packages", () => {
    expect(line({ packs: [pack("p", "a", 1000, 1000, { refs: [{ amt: 200 }] })] })).toMatchObject({ left: 5, paidAhead: 80000, toPay: 20000 });
    expect(line({ packs: [pack("p", "a", 1000, 1000, { adj: [{ n: 1 }] })], lessons: [L("a", "2026-12-01", { packId: "p", units: 2 })] })).toMatchObject({ left: 4, of: 6, value: 60000 });
    expect(line({ packs: [pack("p", "a", 1000, 100, { end: { date: "2026-12-10", price: 400, of: 5 } })] })).toMatchObject({ left: 0, owed: 30000 });
    expect(line({ packs: [pack("p", "a", 1000, 0, { void: true })] })).toBeUndefined();
    const f = read({ packs: [pack("p", "a", 1000, 1000, { expires: "2026-12-01" })] }); expect(f.opening[0]!.lines[0]!.expired).toBe(true); expect(totals(f.opening)).toMatchObject({ left: 0, paidAhead: 0, expired: 1 });
  });
  it("single lessons: owed once given, paid ahead when still to come", () => {
    expect(line({ lessons: [L("a", "2026-12-01")] })).toMatchObject({ left: 0, owed: 25000 });
    expect(line({ lessons: [L("a", "2026-12-30", { status: "booked", paidOn: "2026-12-20" })] })).toMatchObject({ left: 1, paidAhead: 25000 });
    expect(read({ lessons: [L("a", "2026-12-30", { status: "booked" }), L("a", "2026-12-01", { paidOn: "2026-12-01" }), L("a", "2026-12-01", { void: true }), L("a", "2026-12-01", { status: "cancelled" })] }).opening).toEqual([]);
    expect(read({ lessons: [L("a", "2026-12-01", { status: "booked" })] }).pastBooked).toEqual([{ name: "Aida", date: "2026-12-01" }]);
    expect(line({ lessons: [L("a", "2026-12-01", { status: "cancelled", paidOn: "2026-11-20", keepPay: true })] }), "money kept for another lesson").toMatchObject({ left: 1, paidAhead: 25000 });
  });
  it("opening balances: what was true the evening before, also with a file saved later", () => {
    const start = "2027-01-01", full = { students: [{ id: "a", name: "Aida" }], packs: [pack("p", "a", 1100, 500, { pays: [{ amt: 500, date: "2026-11-20" }, { amt: 600, date: "2027-01-01" }], adj: [{ n: 1, date: "2027-01-02" }], refs: [{ amt: 100, date: "2027-01-02" }], end: { date: "2027-01-03", price: 300 }, expires: "2027-01-01" }), pack("new", "a", 900, 900, { date: "2027-01-02" })],
      lessons: [L("a", "2026-12-31", { packId: "p" }), L("a", "2027-01-01", { packId: "p" }), L("a", "2027-01-02"), L("a", "2026-12-30", { paidOn: "2027-01-02" })] };
    const r = readPortal(JSON.stringify(full), "2027-01-04", start); if ("error" in r) throw new Error(r.error);
    expect(r.file.opening[0]!.lines).toMatchObject([{ ref: "pack:p", left: 4, of: 5, value: 88000, paidAhead: 28000, toPay: 60000, expired: false }, { what: "Single lesson", owed: 25000 }]); expect(r.file.later).toBe(2);
    expect(startDay("2026-12-24", 1)).toBe(start); expect(startDay("2027-01-04", 1)).toBe(start); expect(startDay("2027-09-30", 1)).toBe(start); expect(startDay("2026-12-24", 12)).toBe("2026-12-01"); expect(startDay("2027-02-01", 7)).toBe("2026-07-01");
  });
  it("opening balances: knows whom and what it may add", () => {
    const p = (id: string, name: string, phone_key: string | null): Person => ({ id, name, phone_key, student: true }), here = [p("1", "Aida Demo", "123456789"), p("2", "Ben", null), p("3", "Cik Ann", "111111111"), p("4", "Cik Ann", null)];
    expect(studentFor({ name: "aida demo", phone: "0123456789" }, here)).toBe("1"); expect(studentFor({ name: "Aida Demo", phone: "" }, here)).toBe("1"); expect(studentFor({ name: "Ben", phone: "0123456789" }, here)).toBe("2");
    expect(studentFor({ name: "Aida Demo", phone: "0199999999" }, here), "someone else with this name").toBe(""); expect(studentFor({ name: "Cik Ann", phone: "" }, here), "two of them").toBe(""); expect(studentFor({ name: "Son", phone: "0123456789" }, here)).toBe("");
    const l = read({ packs: [pack("f", "a", 0, 0), pack("o", "a", 100, 150, { end: { date: "2026-12-01", price: 100 } })] }).opening[0]!.lines; expect(l).toMatchObject([{ left: 5, value: 0 }, { over: 5000 }]); expect(l.some(canAdd)).toBe(false);
  });
  it("reads prices and survives a damaged file", () => {
    expect(read({ cat: [{ id: "x", name: "Junior  5", size: 5, price: 750.5, months: 6, on: true }, { name: "Old", size: 1, price: 1, until: "2026-01-01" }, { name: "junior 5" }] }).packages).toMatchObject([{ name: "Junior 5", lessons: 5, price: 75050, days: 183, onSale: true }, { onSale: false }]);
    expect(read({ students: [null, 5, { id: "a" }, { id: "b", name: "B" }, { id: "b", name: "Twice" }], lessons: [null, "x", {}], packs: { a: 1 }, cat: "?" }).students).toHaveLength(1);
    for (const t of ["", "[]", "null", "{}", "hello", '{"app":"miy-outsource","lessons":[],"clients":[]}']) expect(readPortal(t, now)).toHaveProperty("error");
  });
  it("recognises people and phone numbers", () => {
    expect(cleanPhone("+60 12-345 6789")).toBe("+60 12-345 6789"); expect(cleanPhone("012.345.6789")).toBe("012 345 6789"); expect(cleanPhone("0123456789 / 0198765432")).toBe(""); expect(cleanPhone("none")).toBe("");
    const here: Person[] = [{ id: "1", name: "Aida Demo", phone_key: "123456789", student: true }, { id: "2", name: "Ben", phone_key: "111111111", student: false }];
    expect(match({ name: "aida  demo", phone: "+60123456789" }, here).kind).toBe("student"); expect(match({ name: "Ben", phone: "0111111111" }, here).kind).toBe("customer"); expect(match({ name: "Ben", phone: "" }, here).kind).toBe("same_name"); expect(match({ name: "Son of Aida", phone: "0123456789" }, here).kind).toBe("phone_taken"); expect(match({ name: "New", phone: "" }, here).kind).toBe("new");
  });
});
