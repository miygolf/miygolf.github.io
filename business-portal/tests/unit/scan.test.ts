import { describe, expect, it } from "vitest";
import { findDate, readReceipt, readStatement, sameAmount } from "@/lib/scan";

// made-up statements in the shapes Malaysian banks print
const running = [
  "STATEMENT DATE : 31/01/27", "DATE TRANSACTION DESCRIPTION AMOUNT BALANCE", "BEGINNING BALANCE 1,000.00",
  "02/01 TRANSFER TO A/C 150.00- 850.00", "DEMO SHOP * BALLS", "05/01/27 TRANSFER FR A/C 250.00+ 1,100.00", "STUDENT A", "09/01 SERVICE CHARGE .50",
  "09/01 SERVICE CHARGE 0.50- 1,099.50", "ENDING BALANCE : 1,099.50", "TOTAL DEBIT : 150.50",
];
describe("bank statements", () => {
  it("reads lines, carried-over descriptions and balances", () => {
    const r = readStatement(running, "2027-02-01");
    expect(r.lines.map((l) => [l.date, l.amount, l.unsure])).toEqual([["2027-01-02", -15000, false], ["2027-01-05", 25000, false], ["2027-01-09", -50, false]]);
    expect(r.lines[0]!.description).toBe("TRANSFER TO A/C DEMO SHOP * BALLS");
    expect([r.opening, r.closing, r.adds]).toEqual([100000, 109950, true]);
  });
  it("works out in and out from the balance when the columns carry no sign", () => {
    const r = readStatement(["Opening Balance 500.00", "1 Mar 2027 POS DEMO MART 20.00 480.00", "3 Mac 2027 IBG CREDIT 100.00 580.00"], "2027-04-01");
    expect(r.lines.map((l) => [l.date, l.amount, l.unsure])).toEqual([["2027-03-01", -2000, false], ["2027-03-03", 10000, false]]);
    expect(r.adds).toBe(true);
  });
  it("says when something does not add up", () => {
    const r = readStatement(["Opening Balance 500.00", "01/03/2027 POS 20.00 480.00", "03/03/2027 POS 30.00 400.00"], "2027-04-01");
    expect(r.adds).toBe(false); expect(r.lines[1]!.unsure).toBe(true);
  });
  it("turns a newest-first list around and puts December in the year before", () => {
    const r = readStatement(["Statement date 05/01/2027", "04/01 DEPOSIT 10.00 CR", "28/12 FEE 1.00 DR"], "2027-01-10");
    expect(r.lines.map((l) => [l.date, l.amount])).toEqual([["2026-12-28", -100], ["2027-01-04", 1000]]);
    expect(r.adds).toBeNull();
  });
});
describe("receipts", () => {
  it("takes the total, not the subtotal, cash or change", () => {
    expect(readReceipt(["DEMO SPORTS SDN BHD", "Tax Invoice", "Date: 12/01/2027 14:03", "Gloves 2 x 25.00 50.00", "Subtotal 50.00", "SST 0.00", "TOTAL RM 50.00", "CASH 100.00", "CHANGE 50.00"])).toEqual({ name: "DEMO SPORTS SDN BHD", date: "2027-01-12", total: 5000 });
  });
  it("prefers the grand total and reads a figure on the next line", () => {
    expect(readReceipt(["Kedai Demo", "3 Ogos 2027", "Total 90.00", "Grand Total", "RM 1,095.40"])).toEqual({ name: "Kedai Demo", date: "2027-08-03", total: 109540 });
  });
  it("leaves empty what is not there", () => { expect(readReceipt(["???", "thank you"])).toEqual({ name: "", date: null, total: null }); expect(findDate("31/02/2027")).toBeNull(); });
  it("finds the payment of the same amount, nearest date first", () => {
    const l = [{ date: "2027-01-01", amount: -5000 }, { date: "2027-01-12", amount: -5000 }, { date: "2027-03-01", amount: -5000 }];
    expect(sameAmount(l, 5000, "2027-01-11").map((x) => x.date)).toEqual(["2027-01-12", "2027-01-01"]);
    expect(sameAmount(l, null, "2027-01-11")).toEqual([]);
  });
});
