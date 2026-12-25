import "server-only";
import { activities, db, isId, newer, rows, rpc, type Row } from "@/lib/data";
import { addDays, addMonths, day, isDate, monthEnd, monthName, monthStart, period, today } from "@/lib/dates";
import { can, type Access } from "@/lib/auth/access";
import { rm } from "@/lib/money";
import { lessonType } from "@/lib/coaching";
import { words } from "@/components/ui/status";

export type Kind = "text" | "money" | "qty" | "date" | "pct";
export interface RCol { label: string; kind: Kind }
export interface RRow { cells: (string | number | null)[]; level?: "head" | "total"; href?: string; code?: string }
export interface RSection { title?: string; cols: RCol[]; rows: RRow[] }
export interface Report { slug: string; title: string; when: string; scope: string; sections: RSection[]; notes: string[]; from: string; to: string }
export interface Params { p?: string; from?: string; to?: string; activity?: string; account?: string; by?: string; kind?: string; party?: string; cmp?: string }

export const REPORTS: { slug: string; title: string; about: string; mode: "range" | "at" | "now"; activity?: boolean; any: string[]; group: string }[] = [
  { slug: "profit-loss", title: "Profit and Loss", about: "Revenue, costs and profit", mode: "range", activity: true, any: ["reports.view"], group: "Statements" },
  { slug: "profit-months", title: "Profit by month", about: "Twelve months side by side", mode: "at", activity: true, any: ["reports.view"], group: "Statements" },
  { slug: "activities", title: "Profit by activity", about: "Coaching, new and preloved side by side", mode: "range", any: ["reports.view"], group: "Statements" },
  { slug: "balance-sheet", title: "Balance Sheet", about: "What the business owns and owes", mode: "at", any: ["reports.view"], group: "Statements" },
  { slug: "cash-flow", title: "Cash Flow Statement", about: "Where money came from and went", mode: "range", activity: true, any: ["reports.view"], group: "Statements" },
  { slug: "equity", title: "Owner Equity Statement", about: "Capital, profit and drawings", mode: "range", any: ["reports.view"], group: "Statements" },
  { slug: "trial-balance", title: "Trial Balance", about: "Every account, debits equal credits", mode: "at", any: ["reports.view", "accounting.view"], group: "Ledgers" },
  { slug: "general-ledger", title: "General Ledger", about: "All entries of one account", mode: "range", activity: true, any: ["reports.view", "accounting.view"], group: "Ledgers" },
  { slug: "receivables", title: "Receivables Ageing", about: "Who owes you, and for how long", mode: "now", activity: true, any: ["reports.view"], group: "Ledgers" },
  { slug: "payables", title: "Payables Ageing", about: "Who you owe, and for how long", mode: "now", activity: true, any: ["reports.view"], group: "Ledgers" },
  { slug: "targets", title: "Target and actual", about: "What you planned, and what happened", mode: "at", any: ["finance.view"], group: "Operations" },
  { slug: "customers", title: "Sales by customer", about: "Your best customers in a period", mode: "range", activity: true, any: ["reports.view"], group: "Operations" },
  { slug: "coaching", title: "Coaching revenue", about: "By coach, student, location, type or month", mode: "range", any: ["coaching.view"], group: "Operations" },
  { slug: "products", title: "Product sales and margin", about: "What sold and what it earned", mode: "range", activity: true, any: ["reports.view"], group: "Operations" },
  { slug: "inventory", title: "Inventory Valuation", about: "Stock on hand at cost", mode: "now", any: ["reports.view", "inventory.view"], group: "Operations" },
  { slug: "expenses", title: "Expenses by category", about: "With receipts and tax treatment", mode: "range", any: ["tax.view"], group: "Operations" },
  { slug: "tax", title: "Tax preparation summary", about: "Figures to hand to your tax agent", mode: "range", any: ["tax.view"], group: "Tax" },
];
export const reportsFor = (a: Access) => REPORTS.filter((r) => can(a, ...r.any));
export const EXPORTABLE = [...REPORTS.map((r) => r.slug), "statement", "month-pack"];
/** One file for the accountant: the main statements of a period, each with its own heading. */
export const PACK = ["profit-loss", "activities", "balance-sheet", "cash-flow", "equity", "trial-balance", "receivables", "payables", "inventory", "expenses"];

const T = (label: string, kind: Kind = "text"): RCol => ({ label, kind });
/** The dates to compare with: the period just before (whole months stay whole months), or the same dates one year earlier. */
export function earlier(from: string, to: string, how: string): { from: string; to: string } {
  const year = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4) === "-02-29" ? "-02-28" : d.slice(4)}`;
  if (how === "year") return { from: year(from), to: year(to) };
  if (from === monthStart(from)) { const n = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1, start = addMonths(from, -n), last = addMonths(to, -n); if (to === monthEnd(to)) return { from: start, to: addDays(from, -1) }; const same = `${last.slice(0, 8)}${to.slice(8)}`; return { from: start, to: isDate(same) ? same : monthEnd(last) }; }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1; return { from: addDays(from, -days), to: addDays(from, -1) };
}
const NAME: Record<string, string> = { revenue: "Revenue", other_income: "Other income", cogs: "Cost of goods sold", operating_expense: "Operating expenses", current_asset: "Current assets", non_current_asset: "Non-current assets", current_liability: "Current liabilities", non_current_liability: "Non-current liabilities", equity: "Equity", operating: "Operating activities", investing: "Investing activities", financing: "Owner and financing" };
const DEDUCT: Record<string, string> = { deductible: "Usually deductible", partial: "Partly deductible", non_deductible: "Not deductible", capital: "Capital item", review: "Ask your tax agent" };

/** The one place where every report is put together. The screen, PDF, Excel and CSV all show exactly this. */
export async function buildReport(a: Access, slug: string, sp: Params): Promise<Report | null> {
  const def = REPORTS.find((r) => r.slug === slug);
  if (slug === "month-pack") return pack(a, sp);
  if (slug !== "statement" && (!def || !can(a, ...def.any))) return null;
  const fy = (await rows((await db()).from("businesses").select("financial_year_start")))[0]?.financial_year_start ?? 1;
  const r = period(sp.p ?? (def?.mode === "range" ? "month" : "year"), sp.from, sp.to, fy), at = isDate(sp.to) ? sp.to : today(), b = { p_business: a.businessId };
  const acts = await activities(), act = def?.activity ? acts.find((x) => x.code === sp.activity) : undefined;
  const range = { ...b, p_from: r.from, p_to: r.to }, ranged = { ...range, p_activity: act?.id ?? null };
  const out: Report = { slug, title: def?.title ?? "Statement of account", when: def?.mode === "at" ? `As at ${day(at)}` : def?.mode === "now" ? `As at ${day(today())}` : `${day(r.from)} to ${day(r.to)}`, scope: def?.activity ? act?.name ?? "All activities" : "", sections: [], notes: [], from: def?.mode === "at" ? at : r.from, to: def?.mode === "at" ? at : r.to };
  const ledger = (id: string) => (can(a, "reports.view", "accounting.view") && id ? `/reports/general-ledger?account=${id}&p=custom&from=${def?.mode === "at" ? `${out.to.slice(0, 4)}-01-01` : out.from}&to=${out.to}${act ? `&activity=${act.code}` : ""}` : undefined);

  if (slug === "profit-loss") {
    const how = sp.cmp === "before" || sp.cmp === "year" ? sp.cmp : "", was = how ? earlier(r.from, r.to, how) : null;
    const [x, o] = await Promise.all([rpc("report_profit_loss", ranged), was ? rpc("report_profit_loss", { ...ranged, p_from: was.from, p_to: was.to }) : null]), rr: RRow[] = [];
    const line = (label: string, v: unknown, before: unknown, more: Partial<RRow> = {}): RRow => ({ cells: o ? [label, before as number, (Math.round(Number(v) * 100) - Math.round(Number(before) * 100)) / 100, v as number] : [label, v as number], ...more });
    const block = (g: string, total: string, k: string) => {
      const list = (x.rows as Row[]).filter((y) => y.group === g), old = ((o?.rows ?? []) as Row[]).filter((y) => y.group === g), gone = old.filter((y) => !list.some((z) => z.account_id === y.account_id)); if (!list.length && !gone.length && g === "other_income") return;
      rr.push({ cells: o ? [NAME[g]!, null, null, null] : [NAME[g]!, null], level: "head" }, ...list.map((y) => line(y.name, y.amount, old.find((z) => z.account_id === y.account_id)?.amount ?? 0, { href: ledger(y.account_id) })), ...gone.map((y) => line(y.name, 0, y.amount, { href: ledger(y.account_id) })), line(total, x.totals[k], o?.totals[k], { level: "total" }));
    };
    block("revenue", "Total revenue", "revenue"); block("cogs", "Total cost of goods sold", "cogs");
    rr.push(line("Gross profit", x.totals.gross_profit, o?.totals.gross_profit, { level: "total", code: "gross_profit" })); block("other_income", "Total other income", "other_income"); block("operating_expense", "Total operating expenses", "expenses");
    rr.push(line("Net profit", x.totals.net_profit, o?.totals.net_profit, { level: "total", code: "net_profit" }));
    out.sections.push({ cols: o ? [T("Account"), T(how === "year" ? "A year ago" : "Before", "money"), T("Change", "money"), T("Amount", "money")] : [T("Account"), T("Amount", "money")], rows: rr });
    if (was) out.notes.push(`Compared with ${day(was.from)} to ${day(was.to)}.`);
    if (x.totals.net_margin !== null) out.notes.push(`Gross margin ${x.totals.gross_margin}%, net margin ${x.totals.net_margin}% of revenue.`);
    if (act) out.notes.push(`Only transactions tagged ${act.name}. Shared overheads are not included.`);
    out.notes.push("Owner drawings and capital are never part of profit.");
  } else if (slug === "profit-months") {
    const x = await newer("report_months", { ...b, p_to: at, p_activity: act?.id ?? null }); if (!x) return behind(out);
    const l = x.rows as Row[], names = Array.from({ length: 12 }, (_, i) => addMonths(x.from, i)), sen = (v: unknown) => Math.round(Number(v) * 100), sum = (gs: string[]) => names.map((_, i) => l.filter((y) => gs.includes(y.group)).reduce((t, y) => t + sen(y.months[i]), 0));
    const line = (label: string, v: number[], more: Partial<RRow> = {}): RRow => ({ cells: [label, ...v.map((n) => n / 100), v.reduce((t, n) => t + n, 0) / 100], ...more }), minus = (p: number[], q: number[]) => p.map((n, i) => n - q[i]!);
    const rev = sum(["revenue"]), cogs = sum(["cogs"]), other = sum(["other_income"]), exp = sum(["operating_expense"]), gross = minus(rev, cogs), net = minus(gross.map((n, i) => n + other[i]!), exp), part = (g: string) => l.filter((y) => y.group === g).map((y) => line(y.name, y.months.map(sen), { href: can(a, "reports.view", "accounting.view") ? `/reports/general-ledger?account=${y.account_id}&p=custom&from=${x.from}&to=${at}${act ? `&activity=${act.code}` : ""}` : undefined }));
    const head = (g: string): RRow => ({ cells: [NAME[g]!, ...names.map(() => null), null], level: "head" });
    out.when = `${monthName(x.from)} to ${monthName(at)}`; out.from = x.from;
    out.sections.push({ cols: [T("Account"), ...names.map((m) => T(`${monthName(m).slice(0, 3)} ${m.slice(2, 4)}`, "money")), T("Total", "money")], rows: [head("revenue"), ...part("revenue"), line("Total revenue", rev, { level: "total" }), ...(cogs.some(Boolean) ? [head("cogs"), ...part("cogs")] : []), line("Gross profit", gross, { level: "total" }), ...(other.some(Boolean) ? [head("other_income"), ...part("other_income")] : []), head("operating_expense"), ...part("operating_expense"), line("Total operating expenses", exp, { level: "total" }), line("Net profit", net, { level: "total", code: "net_profit" })] });
    if (act) out.notes.push(`Only transactions tagged ${act.name}. Shared overheads are not included.`);
    if (at !== monthEnd(at)) out.notes.push(`${monthName(at)} is counted up to ${day(at)}.`);
  } else if (slug === "targets") {
    const x = await newer("report_targets", { ...b, p_month: at }); if (!x) return behind(out);
    const l = (x.rows as Row[]).filter((y) => Number(y.target) > 0 || Number(y.actual) !== 0), sen = (v: unknown) => Math.round(Number(v) * 100);
    out.when = `${monthName(at)}${x.gone < x.days ? `, day ${x.gone} of ${x.days}` : ""}`; out.from = x.month; out.to = monthEnd(at);
    for (const [kind, title] of [["revenue", "Income"], ["expense", "Spending"]] as const) { const m = l.filter((y) => y.kind === kind), sum = (k: string) => m.reduce((t, y) => t + sen(y[k]), 0) / 100, set = m.filter((y) => Number(y.target) > 0);
      if (m.length) out.sections.push({ title, cols: [T(kind === "revenue" ? "Activity" : "Account"), T("Target", "money"), T("Usual", "money"), T("Reached", "pct"), T("Actual", "money")], rows: [...m.map((y) => ({ cells: [y.name, Number(y.target) || null, y.usual, Number(y.target) > 0 ? Math.round((sen(y.actual) / sen(y.target)) * 100) : null, y.actual] })), { cells: ["Total", set.length ? sum("target") : null, sum("usual"), null, sum("actual")], level: "total" as const }] }); }
    if (!out.sections.length) out.sections.push({ cols: [T("Activity"), T("Actual", "money")], rows: [] });
    out.notes.push("Usual is the average of the three months before. Set targets under Plan ahead.");
  } else if (slug === "customers") {
    const l = await newer<Row[]>("report_customers", ranged); if (!l) return behind(out); const sum = (k: string) => l.reduce((t, y) => t + Math.round(Number(y[k]) * 100), 0) / 100;
    out.sections.push({ cols: [T("Customer"), T("Invoices", "qty"), T("Last bought", "date"), T("Still owes", "money"), T("Sales", "money")], rows: [...l.map((y) => ({ cells: [y.name, y.invoices, y.last, Number(y.owes) || null, y.sales], href: can(a, "customers.view") ? `/customers/${y.id}` : undefined })), { cells: ["Total", l.reduce((t, y) => t + Number(y.invoices), 0), null, sum("owes") || null, sum("sales")], level: "total" }] });
    out.notes.push("Invoices of the period less credit notes, before SST. A lesson package counts on the day it was sold here, but lesson by lesson in Profit and Loss.");
  } else if (slug === "activities") {
    const x = await rpc("report_activities", range), l = x.rows as Row[], line = (label: string, k: string, level?: "total"): RRow => ({ cells: [label, ...l.map((y) => y[k]), x.total[k]], level });
    out.sections.push({ cols: [T("Line"), ...l.map((y) => T(y.name, "money")), T("Total", "money")], rows: [line("Revenue", "revenue"), line("Cost of goods sold", "cogs"), line("Gross profit", "gross_profit", "total"), line("Other income", "other_income"), line("Operating expenses", "expenses"), line("Net profit", "net_profit", "total")] });
    out.notes.push("Shared overheads are costs that belong to no single activity.");
  } else if (slug === "balance-sheet") {
    const x = await rpc("report_balance_sheet", { ...b, p_as_of: at }), all = x.rows as Row[], sum = (g: string) => all.filter((y) => y.group === g).reduce((t, y) => t + Math.round(Number(y.amount) * 100), 0) / 100;
    const block = (gs: string[]): RRow[] => gs.flatMap((g) => { const list = all.filter((y) => y.group === g); return list.length ? [{ cells: [NAME[g]!, null], level: "head" as const }, ...list.map((y) => ({ cells: [y.name, y.amount], href: ledger(y.account_id) })), { cells: [`Total ${NAME[g]!.toLowerCase()}`, sum(g)], level: "total" as const }] : []; });
    const eq = all.filter((y) => y.group === "equity");
    out.sections.push({ title: "Assets", cols: [T("Account"), T("Amount", "money")], rows: [...block(["current_asset", "non_current_asset"]), { cells: ["Total assets", x.assets], level: "total" }] },
      { title: "Liabilities and equity", cols: [T("Account"), T("Amount", "money")], rows: [...block(["current_liability", "non_current_liability"]), { cells: ["Total liabilities", x.liabilities], level: "total" }, { cells: ["Owner's equity", null], level: "head" }, ...eq.map((y) => ({ cells: [y.name, y.amount], href: ledger(y.account_id) })), { cells: ["Profit of earlier years", x.prior_earnings] }, { cells: ["Profit of this financial year", x.current_earnings] }, { cells: ["Total equity", x.equity], level: "total" }, { cells: ["Total liabilities and equity", (Math.round(x.liabilities * 100) + Math.round(x.equity * 100)) / 100], level: "total" }] });
    out.notes.push(Number(x.difference) === 0 ? "Balanced: assets equal liabilities plus equity." : `NOT BALANCED by RM ${x.difference}. Open Accounting, Books check.`);
  } else if (slug === "cash-flow") {
    const x = await rpc("report_cash_flow", ranged), rr: RRow[] = [];
    for (const g of ["operating", "investing", "financing"]) { const list = (x.rows as Row[]).filter((y) => y.group === g); if (!list.length) continue; rr.push({ cells: [NAME[g]!, null], level: "head" }, ...list.map((y) => ({ cells: [y.name, y.amount] })), { cells: [`Net: ${NAME[g]!.toLowerCase()}`, x[g]], level: "total" }); }
    rr.push({ cells: ["Change in cash", x.net], level: "total" }); if (!act) rr.push({ cells: ["Cash at the start", x.opening] }, { cells: ["Cash at the end", x.closing], level: "total" });
    out.sections.push({ cols: [T("Line"), T("Amount", "money")], rows: rr }); out.notes.push("Direct method: real movements of bank, cash and e-wallet accounts.");
  } else if (slug === "equity") {
    const x = await rpc("report_equity", range);
    out.sections.push({ cols: [T("Line"), T("Amount", "money")], rows: [{ cells: ["Equity at the start", x.opening], level: "total" }, { cells: ["Capital put in", x.capital] }, { cells: ["Net profit", x.profit] }, { cells: ["Drawings taken out", -x.drawings] }, ...(Number(x.other) ? [{ cells: ["Opening balances and other", x.other] }] : []), { cells: ["Equity at the end", x.closing], level: "total" }] });
  } else if (slug === "trial-balance") {
    const x = await rpc("report_trial_balance", { ...b, p_as_of: at });
    out.sections.push({ cols: [T("Code"), T("Account"), T("Debit", "money"), T("Credit", "money")], rows: [...(x.rows as Row[]).map((y) => ({ cells: [y.code, y.name, y.debit || null, y.credit || null], href: ledger(y.account_id) })), { cells: ["", "Total", x.debit, x.credit], level: "total" }] });
    out.notes.push(Number(x.debit) === Number(x.credit) ? "Balanced: total debits equal total credits." : "NOT BALANCED.");
  } else if (slug === "general-ledger") {
    const acc = isId(sp.account) ? sp.account : (await rows((await db()).from("accounts").select("id").order("account_code").limit(1)))[0]?.id;
    if (!acc) return out;
    const x = await rpc("report_ledger", { ...b, p_account: acc, p_from: r.from, p_to: r.to, p_activity: act?.id ?? null });
    out.title = `General Ledger: ${x.account?.code ?? ""} ${x.account?.name ?? ""}`.trim(); const l = x.rows as Row[];
    out.sections.push({ cols: [T("Date", "date"), T("Number"), T("Description"), T("Debit", "money"), T("Credit", "money"), T("Balance", "money")], rows: [{ cells: [r.from, "", "Balance brought forward", null, null, x.opening], level: "total" }, ...l.map((y) => ({ cells: [y.date, y.number, y.description, y.debit || null, y.credit || null, y.balance], href: `/transactions/${y.journal_id}` })), { cells: [r.to, "", "Balance at the end", null, null, l.at(-1)?.balance ?? x.opening], level: "total" }] });
  } else if (slug === "receivables" || slug === "payables") {
    const x = await rpc("report_ageing", { ...b, p_side: slug === "receivables" ? "receivable" : "payable", p_activity: act?.id ?? null }), path: Record<string, string> = { invoice: "/invoices/", purchase: "/purchases/", expense: "/expenses/" };
    out.sections.push({ title: "Summary", cols: [T("Age"), T("Amount", "money")], rows: [{ cells: ["Not due yet", x.not_due] }, { cells: ["1 to 30 days late", x.d30] }, { cells: ["31 to 60 days late", x.d60] }, { cells: ["61 to 90 days late", x.d90] }, { cells: ["More than 90 days late", x.over90] }, { cells: ["Total", x.total], level: "total" }] },
      { title: "Bills", cols: [T(slug === "receivables" ? "Customer" : "Supplier"), T("Number"), T("Due", "date"), T("Days late", "qty"), T("Balance", "money")], rows: (x.rows as Row[]).map((y) => ({ cells: [y.party ?? "No name", y.number, y.due, Math.max(0, y.days), y.balance], href: `${path[y.type] ?? "/invoices/"}${y.id}` })) });
  } else if (slug === "coaching") {
    const by = ["coach", "student", "location", "lesson_type", "month"].includes(sp.by ?? "") ? sp.by! : "month", l = await rpc<Row[]>("report_coaching", { ...range, p_by: by });
    out.scope = `By ${by.replace("_", " ")}`;
    out.sections.push({ cols: [T(words(by)), T("Lessons", "qty"), T("Revenue", "money")], rows: [...l.map((y) => ({ cells: [by === "month" ? monthName(`${y.label}-01`) : by === "lesson_type" ? lessonType(y.label) : y.label || "Not set", y.lessons, y.revenue] })), { cells: ["Total", l.reduce((t, y) => t + Number(y.lessons), 0), l.reduce((t, y) => t + Math.round(Number(y.revenue) * 100), 0) / 100], level: "total" }] });
    out.notes.push("Lesson income only: a package counts lesson by lesson, not when it is paid.");
  } else if (slug === "products") {
    let q = (await db()).from("sale_items").select("description, quantity, returned_quantity, total, tax_amount, total_cost, returned_cost, product_id, activity_id, products(product_name, sku), sales!inner(sale_date, status), invoice_items(net, credited_net)").eq("sales.status", "invoiced").gte("sales.sale_date", r.from).lte("sales.sale_date", r.to).limit(20000);
    if (act) q = q.eq("activity_id", act.id);
    const m = new Map<string, { name: string; sku: string; q: number; rev: number; cost: number }>();
    for (const y of await rows(q)) { const k = y.product_id ?? `x${y.description}`, o = m.get(k) ?? { name: y.products?.product_name ?? y.description, sku: y.products?.sku ?? "", q: 0, rev: 0, cost: 0 }; o.q += Number(y.quantity) - Number(y.returned_quantity); o.rev += Math.round((Number(y.invoice_items?.net ?? Number(y.total) - Number(y.tax_amount)) - Number(y.invoice_items?.credited_net ?? 0)) * 100); o.cost += Math.round((Number(y.total_cost) - Number(y.returned_cost)) * 100); m.set(k, o); }
    const l = [...m.values()].sort((x, y) => y.rev - x.rev), t = l.reduce((x, y) => ({ q: x.q + y.q, rev: x.rev + y.rev, cost: x.cost + y.cost }), { q: 0, rev: 0, cost: 0 });
    out.sections.push({ cols: [T("Product"), T("SKU"), T("Quantity", "qty"), T("Revenue", "money"), T("Cost", "money"), T("Gross profit", "money")], rows: [...l.map((y) => ({ cells: [y.name, y.sku, y.q, y.rev / 100, y.cost / 100, (y.rev - y.cost) / 100] })), { cells: ["Total", "", t.q, t.rev / 100, t.cost / 100, (t.rev - t.cost) / 100], level: "total" }] });
    out.notes.push("By sale date, after returns, before SST. Cost is the real cost of the stock sold.");
  } else if (slug === "inventory") {
    const x = await rpc("report_inventory", b), l = (x.rows as Row[]).filter((y) => Number(y.quantity) > 0);
    out.sections.push({ cols: [T("Product"), T("SKU"), T("Type"), T("Quantity", "qty"), T("Average cost", "money"), T("Value", "money")], rows: [...l.map((y) => ({ cells: [y.name, y.sku, words(y.classification), y.quantity, y.unit_cost, y.value], href: `/inventory/${y.id}` })), { cells: ["Total", "", "", x.quantity, null, x.value], level: "total" }] });
    out.notes.push(`New stock ${rm(x.new_value)}, preloved stock ${rm(x.preloved_value)}. The total equals the inventory accounts in the Balance Sheet.`);
  } else if (slug === "expenses" || slug === "tax") {
    const x = await rpc("report_tax", range), e = x.expenses as Row[];
    if (slug === "tax") {
      out.sections.push({ title: "Business result", cols: [T("Line"), T("Amount", "money")], rows: [{ cells: ["Revenue", x.profit_loss.revenue] }, { cells: ["Cost of goods sold", x.profit_loss.cogs] }, { cells: ["Other income", x.profit_loss.other_income] }, { cells: ["Operating expenses", x.profit_loss.expenses] }, { cells: ["Accounting profit (not taxable profit)", x.profit_loss.net_profit], level: "total" }] });
    }
    out.sections.push({ title: "Expenses by category", cols: [T("Category"), T("Tax treatment"), T("Receipts missing", "qty"), T("Amount", "money")], rows: [...e.map((y) => ({ cells: [y.category, DEDUCT[y.treatment] ?? words(y.treatment ?? ""), y.without_receipt, y.amount] })), { cells: ["Total", "", e.reduce((t, y) => t + Number(y.without_receipt), 0), e.reduce((t, y) => t + Math.round(Number(y.amount) * 100), 0) / 100], level: "total" }] });
    if (slug === "tax") {
      out.sections.push({ title: "Sales by SST code", cols: [T("Code"), T("Rate", "pct"), T("Sales before tax", "money"), T("SST", "money")], rows: (x.sst as Row[]).map((y) => ({ cells: [y.code === "-" ? "No tax code" : `${y.code} ${y.description}`, y.rate, y.taxable, y.tax] })) });
      if (x.assets.length) out.sections.push({ title: "Assets, for capital allowance", cols: [T("Asset"), T("Bought", "date"), T("Cost", "money"), T("Note")], rows: (x.assets as Row[]).map((y) => ({ cells: [`${y.number ?? y.asset_number ?? ""} ${y.name}`.trim(), y.acquired_on ?? y.date, y.cost, y.capital_allowance_note ?? y.note ?? ""] })) });
      out.notes.push("Prepared from your records to help with the yearly return. It is not a tax computation and has not been checked by LHDN or Customs. Tax treatment is a starting point: confirm it with your tax agent.");
    } else out.notes.push("Tax treatment is a starting point. Confirm it with your tax agent.");
  } else if (slug === "statement") {
    const kind = sp.kind === "supplier" ? "supplier" : "customer"; if (!isId(sp.party) || !can(a, kind === "customer" ? "customers.view" : "suppliers.view")) return null;
    const who = (await rows((await db()).from(kind === "customer" ? "customers" : "suppliers").select("name, phone, address, postcode, city, state").eq("id", sp.party)))[0]; if (!who) return null;
    const x = await rpc("report_statement", { ...b, p_side: kind, p_party: sp.party, p_from: r.from, p_to: r.to });
    out.scope = [who.name, who.phone, [who.address, who.postcode, who.city, who.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
    out.sections.push({ cols: [T("Date", "date"), T("Description"), T("Charge", "money"), T("Payment", "money"), T("Balance", "money")], rows: [{ cells: [r.from, "Balance brought forward", null, null, x.opening], level: "total" }, ...(x.rows as Row[]).map((y) => ({ cells: [y.date, [y.what, y.number].filter(Boolean).join(" "), y.charge || null, y.payment || null, y.balance] })), { cells: [r.to, kind === "customer" ? "Balance due to us" : "Balance we owe", null, null, x.closing], level: "total" }] });
    out.notes.push("A negative balance is credit in favour of the other side.");
  }
  return out;
}
/** The database has not had the update this report needs. */
function behind(out: Report): Report { out.sections.push({ cols: [T("Report")], rows: [] }); out.notes.push("This report needs the newest database update. The owner runs it once in Supabase."); return out; }
async function pack(a: Access, sp: Params): Promise<Report | null> {
  if (!can(a, "reports.view")) return null;
  const list: Report[] = [];
  // Profit and Loss comes first; its last day is the day of the Balance Sheet and the Trial Balance.
  for (const slug of PACK) { const at = REPORTS.find((r) => r.slug === slug)!.mode !== "range", r = await buildReport(a, slug, at ? { to: list[0]?.to } : { ...sp, activity: undefined, cmp: slug === "profit-loss" ? "before" : undefined }); if (r) list.push(r); }
  const first = list[0]; if (!first) return null;
  return { slug: "month-pack", title: "Accounts pack", when: first.when, scope: "", from: first.from, to: first.to, notes: [...new Set(list.flatMap((r) => r.notes))],
    sections: list.flatMap((r) => r.sections.map((s, i) => ({ ...s, title: [i === 0 || !s.title ? r.title : `${r.title}: ${s.title}`, i === 0 && s.title, r.when !== first.when && `(${r.when.replace("As at", "as at")})`].filter(Boolean).join(" ").replace(/^(.+?) (Summary|Assets)\b/, "$1: $2") })) ) };
}
