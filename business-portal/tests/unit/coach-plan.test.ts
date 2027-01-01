import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { COSTWORDS, MANY, diff, plan, planStudents, waitFor, type CoachRow, type CoachSettings, type State } from "@/lib/coach/plan";

const set: CoachSettings = { start: "2027-01-01", accounts: { Cash: "c", "DuitNow / QR": "b" }, expenseFrom: "b", categories: { "Range fee": "r", Other: "o" } }, banks = [{ id: "c", kind: "cash" }, { id: "b", kind: "bank" }], today = "2027-03-10";
const row = (col: string, id: string, data: object | null): CoachRow => ({ col, id, data: data as never, deleted: !data });
const S = (id: string, name: string, phone = "", more = {}) => row("portal_students", id, { id, name, phone, ...more });
const P = (id: string, more = {}) => row("portal_packs", id, { id, studentId: "a", name: "5 Lessons Promo", size: 5, price: 1100, date: "2027-01-10", pays: [{ id: "y1", date: "2027-01-10", amt: 550, method: "Cash", no: "RCP-2027-001" }], adj: [], ...more });
const L = (id: string, date: string, more = {}) => row("portal_lessons", id, { id, studentId: "a", date, time: "09:00", mins: 60, units: 1, status: "done", packId: "", itemName: "Single Lesson", fee: 250, paidOn: "", method: "", ...more });
const go = (...rows: CoachRow[]) => plan([S("a", "Aida"), ...rows], set, banks, today).units, refs = (u?: { records: { ref: string }[] }) => u?.records.map((r) => r.ref);
const empty: State = { units: {}, records: {} };

describe("MIY portal link: what is posted", () => {
  it("a package is one sale; its lessons carry no fee of their own", () => {
    const u = go(P("p"), L("1", "2027-01-12", { packId: "p", fee: 0 }), L("2", "2027-01-19", { packId: "p", units: 1.5, fee: 250, paidOn: "2027-01-19" }), L("3", "2027-03-20", { packId: "p", status: "booked" }), L("4", "2027-02-01", { packId: "p", status: "cancelled" }));
    expect(u).toHaveLength(1); expect(refs(u[0])).toEqual(["pack:p:sale", "pack:p:size", "pack:p:lesson:1", "pack:p:lesson:2", "pack:p:pay:y1"]);
    expect(u[0]!.records[0]).toMatchObject({ price: "1100.00", size: "5" }); expect(u[0]!.records[3]).toMatchObject({ mode: "package", units: "1.5" }); expect(u[0]!.records[4]).toMatchObject({ amount: "550.00", method: "cash", bank_account_id: "c", reference: "RCP-2027-001" });
  });
  it("single lessons: given, paid, kept, void, free, still to come", () => {
    const one = (more: object, date = "2027-02-01") => go(L("x", date, more))[0];
    expect(refs(one({}))).toEqual(["lesson:x"]); expect(refs(one({ paidOn: "2027-02-03", method: "Card" }))).toEqual(["lesson:x", "lesson:x:pay"]); expect(one({ paidOn: "2027-02-03", method: "Card" })!.records[1]).toMatchObject({ way: "Card", bank_account_id: "" });
    expect(refs(one({ status: "booked", paidOn: "2027-03-01" }, "2027-03-20"))).toEqual(["lesson:x:pay"]); expect(one({ status: "booked" }, "2027-03-20")).toBeUndefined(); expect(one({ status: "cancelled" })).toBeUndefined(); expect(one({ status: "cancelled", paidOn: "2027-01-20" }), "cancelled but marked paid: not money, as in MIY portal").toBeUndefined();
    expect(refs(one({ status: "cancelled", paidOn: "2027-01-20", keepPay: true }))).toEqual(["lesson:x:pay"]); expect(refs(one({ void: true, paidOn: "2027-02-01" }))).toEqual(["lesson:x:pay"]); expect(one({ fee: 0, trial: true })!.records[0]).toMatchObject({ mode: "free" }); expect(one({ status: "noshow" })!.records[0]).toMatchObject({ noshow: true, mode: "fee" });
  });
  it("before the books began: only what happens after goes in, on the opening balance", () => {
    expect(go(P("p", { date: "2026-11-20", pays: [{ id: "y", date: "2026-11-20", amt: 550 }] }), L("1", "2026-12-12", { packId: "p" }))).toEqual([]);
    const u = go(P("p", { date: "2026-11-20", pays: [{ id: "y", date: "2026-11-20", amt: 550 }, { id: "z", date: "2027-01-05", amt: 550 }] }), L("1", "2026-12-12", { packId: "p" }), L("2", "2027-01-05", { packId: "p" }))[0]!;
    expect(u.old).toBe(true); expect(refs(u)).toEqual(["pack:p:size", "pack:p:lesson:2", "pack:p:pay:z"]);
    expect(go(L("x", "2026-12-12"))).toEqual([]); expect(go(L("x", "2026-12-12", { paidOn: "2027-01-02" }))[0]).toMatchObject({ old: true, records: [{ ref: "lesson:x:pay" }] }); expect(go(L("x", "2027-01-05", { paidOn: "2026-12-30" }))[0]).toMatchObject({ old: true, records: [{ mode: "package" }] });
    expect(go(P("p", { pays: [{ id: "y", date: "2026-12-30", amt: 550 }] }))[0]!.problem).toMatch(/before the first day/);
  });
  it("stopped early, given back, void, deleted, extra lessons", () => {
    const u = go(P("p", { end: { date: "2027-02-01", price: 400 }, refs: [{ id: "r", date: "2027-02-01", amt: 150, method: "Cash" }], adj: [{ n: 1, date: "2027-01-20" }, { n: -4, date: "2027-02-01", end: true }] }))[0]!;
    expect(refs(u)).toEqual(["pack:p:sale", "pack:p:size", "pack:p:pay:y1", "pack:p:end", "pack:p:back:r"]); expect(u.records[1]).toMatchObject({ n: 1 }); expect(u.records[3]).toMatchObject({ was: "1100.00", price: "400.00" });
    expect(refs(go(P("p", { void: true }))[0]), "money for a void package is still there").toEqual(["pack:p:pay:y1"]); expect(go(row("portal_packs", "p", null), L("1", "2027-01-12", { packId: "p" }))[0]!.problem).toMatch(/deleted/);
  });
  it("expenses, and how many past lessons are still booked", () => {
    const p = plan([row("pt2_exps", "e", { date: "2027-01-03", amt: 80.5, cat: "Range fee", note: "Bay 3" }), row("pt2_exps", "f", { date: "2026-12-31", amt: 10 }), L("b", "2027-03-01", { status: "booked" })], set, banks, today);
    expect(p.units).toMatchObject([{ kind: "expense", records: [{ amount: "80.50", category_id: "r", description: "Bay 3", method: "bank_transfer" }] }]); expect(p.late).toBe(1);
  });
  it("Planner business costs come in too, but never one the portal already has", () => {
    const T = (id: string, date: string, amt: number, more = {}) => row("pln_tx", id, { id, kind: "exp", biz: true, date, amt, cat: "Fuel", desc: "Petrol", ...more });
    const portal = row("pt2_exps", "e", { date: "2027-01-03", amt: 80, cat: "Range fee" });
    const u = go(portal, T("same", "2027-01-04", 80), T("second", "2027-01-03", 80), T("other", "2027-02-01", 45.5), T("private", "2027-02-01", 10, { biz: false }), T("later", "2027-02-01", 11, { st: "plan" }), T("old", "2026-12-30", 12), T("in", "2027-02-01", 13, { kind: "inc" }));
    expect(u.map((x) => x.unit)).toEqual(["exp:e", "pexp:same", "pexp:other"]); // "second" is the exact day, so it is the twin
    expect(u[2]!.records[0]).toMatchObject({ amount: "45.50", cat: "Travel", category_id: "o", description: "Petrol (Planner)" });
  });
  it("own pay is a drawing from the named account, never an expense, and follows a delete", () => {
    const two = [...banks, { id: "o", kind: "bank", account_name: "Octa Biz" }, { id: "h", kind: "bank", account_name: "HLB Biz" }], D = (id: string, more = {}) => row("pt2_draws", id, { id, date: "2027-02-01", amt: 500, acct: "HLB Biz", note: "", ...more });
    const p = plan([D("1"), D("2", { acct: "Octa Biz", note: "January pay" }), D("3", { acct: "Maybank" }), D("4", { date: "2026-12-30" }), D("5", { acct: "Cash" })], set, two, today);
    expect(p.units.map((u) => [u.unit, u.records[0]!.kind, u.records[0]!.bank_account_id, !!u.problem])).toEqual([["draw:1", "drawing", "h", false], ["draw:2", "drawing", "o", false], ["draw:3", "drawing", "", true], ["draw:5", "drawing", "c", false]]);
    expect(p.units[1]!.records[0]).toMatchObject({ amount: "500.00", description: "Paid to myself: January pay" });
    const u = p.units[0]!, st: State = { units: { [u.unit]: { h: u.hash, s: "ok" } }, records: { [u.unit]: [u.unit, u.records[0]!.hash] } };
    expect(diff(plan([D("1")], set, two, today), st).send).toEqual([]); expect(diff(plan([row("pt2_draws", "1", null)], set, two, today), st).send).toMatchObject([{ unit: "draw:1", records: [] }]);
    expect(diff(plan([row("pt2_draws", "1", null)], set, two, today), { units: { "draw:1": { h: "x", s: "issue" } }, records: {} }).send, "a question about one that was deleted goes away").toHaveLength(1);
    expect(waitFor([u], st)[0]!.problem).toMatch(/latest update/); expect(waitFor([u], { ...st, drawings: true })[0]!.problem).toBeUndefined();
  });
  it("toll, range fee, golf ball, equipment, green fee and fuel are costs without the tick; unticked stays out", () => {
    const T = (id: string, desc: string, more = {}) => row("pln_tx", id, { id, kind: "exp", date: "2027-02-01", amt: 10, cat: "Other", desc, ...more });
    const u = go(T("a", "Toll PLUS"), T("b", "Range fee"), T("c", "golf balls"), T("d", "New equipment"), T("e", "Green fee KLGCC"), row("pln_tx", "f", { id: "f", kind: "exp", date: "2027-02-01", amt: 3, cat: "Tolls" }), T("i", "Petrol Shell"), T("g", "Toll balik kampung", { biz: false }), T("h", "Nasi lemak, Stollen"));
    expect(u.map((x) => x.unit).sort()).toEqual(["a", "b", "c", "d", "e", "f", "i"].map((i) => `pexp:${i}`));
    expect(readFileSync("../planner/js/rules.js", "utf8")).toContain(`COSTWORDS=${COSTWORDS}`);
  });
  it("a Planner cost posted first is taken out when the portal gets the same one", () => {
    const t = row("pln_tx", "t", { id: "t", kind: "exp", biz: true, date: "2027-02-01", amt: 20, cat: "Other" }), before = go(t)[0]!;
    const st: State = { units: { [before.unit]: { h: before.hash, s: "ok" } }, records: { [before.unit]: [before.unit, before.records[0]!.hash] } };
    const p = plan([t, row("pt2_exps", "e", { date: "2027-02-01", amt: 20 })], set, banks, today);
    expect(diff(p, st).send.map((x) => [x.unit, x.records.length])).toEqual([["pexp:t", 0], ["exp:e", 1]]);
    expect(diff(plan([row("pln_tx", "t", null)], set, banks, today), st).send).toMatchObject([{ unit: "pexp:t", records: [] }]);
  });
  it("a new choice of account does not post old records again; a new amount does", () => {
    const h = (s: CoachSettings, amt = 550) => plan([P("p", { pays: [{ id: "y1", date: "2027-01-10", amt, method: "Cash" }] })], s, banks, today).units[0]!.hash;
    expect(h({ ...set, accounts: { Cash: "b" } })).toBe(h(set)); expect(h(set, 500)).not.toBe(h(set));
  });
});

describe("MIY portal link: who and what changed", () => {
  const here = [{ id: "1", name: "Aida Demo", phone_key: "123456789", student: true }, { id: "2", name: "Ben", phone_key: "111111111", student: false }];
  it("links people for sure, adds new ones, asks when unclear", () => {
    const f = (...r: CoachRow[]) => planStudents(r, empty, here, today);
    expect(f(S("a", "aida demo", "012-345 6789"), S("b", "Ben", "0111111111"), S("c", "Chong", "0199999999"))).toMatchObject([{ data: { customer_id: "1" } }, { data: { customer_id: "2" } }, { unit: "student:c" }]); expect(f(S("c", "Chong"))[0]!.data).not.toHaveProperty("customer_id");
    expect(f(S("a", "Aida Demo", "0198888888"))[0]).toMatchObject({ problem: expect.stringContaining("same person"), data: { like_id: "1" } }); expect(f(S("d", "Dad of Aida", "0123456789"))[0]!.problem).toMatch(/same phone/);
    expect(f(S("x", "Zul", "0130000000"), S("y", "Zul", "0130000000")), "twice there: one at a time").toHaveLength(1); expect(f(S("i", "Old", "", { inactive: true }))).toEqual([]);
    expect(planStudents([S("a", "Aida D.")], { units: {}, records: { "student:a": ["student:a", "old"] } }, here, today)).toMatchObject([{ data: { name: "Aida D." } }]);
  });
  const state = (u: ReturnType<typeof go>): State => ({ units: Object.fromEntries(u.map((x) => [x.unit, { h: x.hash, s: "ok" as const }])), records: { "student:a": ["student:a", "h"], ...Object.fromEntries(u.flatMap((x) => x.records.map((r) => [r.ref, [x.unit, r.hash] as [string, string]]))) } });
  const P2 = (rows: CoachRow[]) => plan([S("a", "Aida"), ...rows], set, banks, today);
  it("sends nothing twice, and only what changed", () => {
    const rows = [P("p"), L("x", "2027-02-01"), L("y", "2027-02-02")], st = state(P2(rows).units);
    expect(diff(P2(rows), st).send).toEqual([]); expect(diff(P2([P("p"), L("x", "2027-02-01", { fee: 200 }), L("y", "2027-02-02")]), st).send.map((u) => u.unit)).toEqual(["lesson:x"]);
    expect(diff(P2(rows), empty).send, "nobody is linked yet").toEqual([]);
  });
  it("deleted there is taken out; simply missing is not", () => {
    const st = state(P2([L("x", "2027-02-01")]).units);
    expect(diff(P2([row("portal_lessons", "x", null)]), st).send).toMatchObject([{ unit: "lesson:x", records: [] }]); expect(diff(P2([]), st).send[0]!.problem).toMatch(/no longer in MIY portal/);
    const sp = state(P2([P("p"), L("1", "2027-02-01", { packId: "p" })]).units); expect(diff(P2([P("p")]), sp).send[0]!.problem).toMatch(/no longer/); expect(diff(P2([P("p"), row("portal_lessons", "1", null)]), sp).send[0]!.problem).toBeUndefined();
    expect(diff(P2([row("portal_lessons", "x", null)]), { ...st, units: { "lesson:x": { h: "", s: "ignored" } } }).send).toEqual([]);
  });
  it("a single lesson moved onto a package leaves one and joins the other", () => {
    const st = state(P2([P("p"), L("x", "2027-02-01")]).units), w = diff(P2([P("p"), L("x", "2027-02-01", { packId: "p" })]), st).send; expect(w.map((u) => u.unit).sort()).toEqual(["lesson:x", "pack:p"]); expect(w.find((u) => u.unit === "lesson:x")!.records).toEqual([]);
  });
  it("many changes at once wait for the owner; new records do not", () => {
    const many = Array.from({ length: MANY + 1 }, (_, i) => L(`m${i}`, "2027-02-01")), st = state(P2(many).units), gone = [...many.map((r) => row("portal_lessons", r.id, null)), L("new", "2027-02-05")];
    expect(diff(P2(gone), st)).toMatchObject({ held: MANY + 1, send: [{ unit: "lesson:new" }] }); expect(diff(P2(gone), st, true).send).toHaveLength(MANY + 2);
  });
});

describe("MIY portal link: the account chosen there", () => {
  const two = [{ id: "c", kind: "cash", account_name: "Cash box" }, { id: "b", kind: "bank", account_name: "Maybank" }, { id: "o", kind: "bank", account_name: "Octa Biz" }, { id: "h", kind: "bank", account_name: "HLB Business" }];
  const run = (...rows: CoachRow[]) => plan([S("a", "Aida"), ...rows], set, two, today).units;
  const E = (id: string, more = {}) => row("pt2_exps", id, { id, date: "2027-02-01", amt: 10, cat: "Range fee", ...more });
  const one = (u: ReturnType<typeof run>, kind: string) => u.flatMap((x) => x.records).find((r) => r.kind === kind)!;
  it("money in and out goes to the account with that name, or its first word", () => {
    const paid = (acct?: string) => one(run(L("1", "2027-01-12", { paidOn: "2027-01-12", method: "Bank transfer", acct })), "pay");
    expect([paid("Octa Biz").bank_account_id, paid("HLB Biz").bank_account_id]).toEqual(["o", "h"]);
    expect(one(run(E("e", { acct: "Octa Biz" })), "expense")).toMatchObject({ pay: "bank", bank_account_id: "o" });
    expect(one(run(E("e", { acct: "Cash" })), "expense")).toMatchObject({ pay: "bank", bank_account_id: "c", method: "cash" });
    expect(one(run(E("e", { acct: "Own pocket" })), "expense").pay).toBe("owner");
  });
  it("without a choice nothing changes, and a changed choice is posted again", () => {
    expect(one(run(E("e")), "expense")).toMatchObject({ pay: "bank", bank_account_id: "b" });
    expect(one(run(E("e", { acct: "" })), "expense").hash).toBe(one(go(E("e")), "expense").hash);
    expect(one(run(E("e", { acct: "Octa Biz" })), "expense").hash).not.toBe(one(run(E("e", { acct: "HLB Biz" })), "expense").hash);
  });
  it("an account that is not here is asked about, not guessed", () => {
    const u = run(E("e", { acct: "Public Bank" }))[0]!;
    expect(u.problem).toContain("Public Bank");
  });
});
