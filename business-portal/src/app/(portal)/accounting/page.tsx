import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, PageHead, Pager, Tabs } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { FormDialog } from "@/components/form/form-dialog";
import type { Field } from "@/components/form/fields";
import { QuickButton } from "@/components/form/quick-button";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Activity, Status } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { SIZE, activities, db, like, pageOf, paged, range, rows, rpc, type Row, type Search } from "@/lib/data";
import { addMonths, dateTime, day, monthName, monthStart, today } from "@/lib/dates";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Accounting" };
const GROUPS: [string, string][] = [["current_asset", "Current asset"], ["non_current_asset", "Non-current asset"], ["current_liability", "Current liability"], ["non_current_liability", "Non-current liability"], ["equity", "Owner's equity"], ["revenue", "Revenue"], ["other_income", "Other income"], ["cogs", "Cost of goods sold"], ["operating_expense", "Operating expense"]];
export default async function Accounting({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("accounting.view"), sp = await searchParams, tab = ["journals", "periods", "check"].includes(sp.tab ?? "") ? sp.tab! : "", page = pageOf(sp.page), q = like(sp.q), d = await db();
  let body, action;
  if (tab === "journals") {
    const acts = await activities(); let s = d.from("journal_entries").select("id, journal_number, transaction_date, description, total, status, business_activity_id", { count: "exact" }).eq("source_type", "manual").order("transaction_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
    if (sp.status) s = s.eq("status", sp.status); if (q) s = s.or(`description.ilike.%${q}%,journal_number.ilike.%${q}%`);
    const { rows: list, total } = await paged(s);
    if (can(a, "journals.create")) action = <Button asChild><Link href="/accounting/journal">New journal</Link></Button>;
    body = <><Filters key="j" search="Description or number" selects={[{ name: "status", label: "Status", all: "Every status", options: [["pending", "Waiting for approval"], ["posted", "Posted"], ["reversed", "Reversed"], ["rejected", "Rejected"]] }]} /><DataTable label="Manual journals" rows={list} id={(r) => r.id} href={(r) => `/transactions/${r.id}`} empty="No manual journals. Everyday entries are made for you by sales, payments and expenses." cols={[{ label: "Number", cell: (r) => r.journal_number ?? "Draft", on: "sub" }, { label: "Description", cell: (r) => r.description, on: "title" }, { label: "Date", cell: (r) => day(r.transaction_date) }, { label: "Activity", cell: (r) => <Activity code={acts.find((x) => x.id === r.business_activity_id)?.code} /> }, { label: "Status", cell: (r) => <Status value={r.status} /> }, { label: "Amount", cell: (r) => rm(r.total), num: true, on: "value" }]} /><Pager page={page} size={SIZE} total={total} params={sp} base="/accounting" /></>;
  } else if (tab === "periods") {
    const [per, log] = await Promise.all([rows(d.from("fiscal_periods").select("*")), rows(d.from("accounting_period_locks").select("*").order("locked_at", { ascending: false }).limit(20))]);
    const list = Array.from({ length: 18 }, (_, i) => addMonths(monthStart(today()), -i)).map((m) => ({ m, x: per.find((p) => String(p.period_start) === m) })), manage = can(a, "periods.manage");
    body = <><p className="mb-4 text-sm text-muted-foreground">Close a month when it is finished. Nothing can be posted or reversed with a date in a closed month.</p><DataTable label="Months" rows={list} id={(r) => r.m} cols={[{ label: "Month", cell: (r) => monthName(r.m), on: "title" }, { label: "Closed on", cell: (r) => (r.x?.status === "closed" ? `Closed ${dateTime(r.x.closed_at)}` : "") }, { label: "Status", cell: (r) => <Status value={r.x?.status === "closed" ? "closed" : "open"} /> }, { label: "Change", cell: (r) => !manage ? "" : r.x?.status === "closed" ? <FormDialog op="set_period_status" title={`Reopen ${monthName(r.m)}`} button="Reopen" size="sm" variant="outline" submit="Reopen" fixed={{ month: r.m, close: false }} fields={[{ name: "reason", label: "Reason", required: true }]} /> : <QuickButton op="set_period_status" data={{ month: r.m, close: true }} size="sm" variant="outline">Close</QuickButton>, on: "value", num: true }]} />
      {log.some((l) => l.unlocked_at) && <p className="mt-3 text-xs text-muted-foreground">Last reopened: {log.filter((l) => l.unlocked_at).slice(0, 3).map((l) => `${dateTime(l.unlocked_at)} (${l.reason})`).join("; ")}</p>}</>;
  } else if (tab === "check") {
    const x = await rpc("report_books_check", { p_business: a.businessId });
    body = <><Alert variant={x.ok ? "success" : "error"} className="mb-4">{x.ok ? "The books agree. Every detail list equals its account." : "Something does not agree. Do not close the month; look at the lines with a difference."}</Alert><DataTable label="Checks" rows={x.checks as Row[]} id={(r) => r.name} cols={[{ label: "Check", cell: (r) => r.name, on: "title" }, { label: "Ledger", cell: (r) => <><span className="md:hidden">Ledger </span>{rm(r.ledger)}</>, num: true }, { label: "Details", cell: (r) => <><span className="md:hidden">Details </span>{rm(r.detail)}</>, num: true }, { label: "Difference", cell: (r) => (Number(r.difference) === 0 ? <Status value="matched" label="Agrees" /> : <Status value="void" label={rm(r.difference)} />), num: true, on: "value" }]} /></>;
  } else {
    const [acc, tb] = await Promise.all([rows(d.from("accounts").select("*").order("account_code")), rpc("report_trial_balance", { p_business: a.businessId, p_as_of: today() })]), bal = new Map((tb.rows as Row[]).map((r) => [r.account_id, r]));
    const f: Field[] = [{ name: "report_group", label: "Kind", type: "select", required: true, options: GROUPS.map(([value, label]) => ({ value, label })) }, { name: "account_code", label: "Code", required: true, half: true, placeholder: "6920" }, { name: "account_name", label: "Name", required: true }, { name: "description", label: "Description" }], ef: Field[] = [{ name: "account_code", label: "Code", required: true, half: true }, { name: "account_name", label: "Name", required: true }, { name: "description", label: "Description" }, { name: "is_active", label: "In use", type: "check" }], manage = can(a, "accounts.manage");
    if (manage) action = <FormDialog op="save_account" title="New account" button="Add account" fields={f} initial={{ report_group: "operating_expense" }} fixed={{ is_active: true }} />;
    body = <>{GROUPS.map(([g, label]) => { const list = acc.filter((x) => x.report_group === g); return list.length ? <section key={g} className="mb-5"><h2 className="mb-2 text-sm font-semibold text-muted-foreground">{label}</h2><ul className="divide-y overflow-hidden rounded-xl border bg-card">{list.map((x) => { const b = bal.get(x.id); return <li key={x.id} className="flex min-h-13 items-center gap-3 px-4 py-2 text-sm"><Link href={`/reports/general-ledger?account=${x.id}&p=year`} className="min-w-0 flex-1 hover:underline"><span className="num mr-2 text-muted-foreground">{x.account_code}</span><span className="font-medium">{x.account_name}</span></Link>{!x.is_active && <Status value="inactive" />}<span className="num text-right">{b ? <>{rm(Number(b.debit) || Number(b.credit))} <span className="text-xs text-muted-foreground">{Number(b.debit) ? "Dr" : "Cr"}</span></> : <span className="text-muted-foreground">-</span>}</span>{manage && <FormDialog op="save_account" title="Edit account" button="Edit" size="sm" variant="ghost" fields={ef} initial={{ account_code: x.account_code, account_name: x.account_name, description: x.description ?? "", is_active: x.is_active }} fixed={{ id: x.id }} />}</li>; })}</ul></section> : null; })}</>;
  }
  return <><PageHead title="Accounting" sub={tab ? undefined : "Chart of accounts with today's balances"}>{action}</PageHead><Tabs base="/accounting" current={tab} tabs={[["", "Accounts"], ["journals", "Manual journals"], ["periods", "Months"], ["check", "Books check"]]} />{body}</>;
}
