import Link from "next/link";
import { DataTable, Empty, PageHead, Pager, Section, Stat, Tabs } from "@/components/data/table";
import { FormDialog } from "@/components/form/form-dialog";
import { ImportStatement } from "@/components/form/import-statement";
import { QuickButton } from "@/components/form/quick-button";
import { ScanReceipts } from "@/components/form/scan-receipts";
import { ScanStatement } from "@/components/form/scan-statement";
import { AddFile } from "@/components/form/add-file";
import { Alert } from "@/components/ui/alert";
import { Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { SIZE, activities, activityOptions, db, expenseCategories, payChoices, isId, one, pageOf, paged, range, rows, rpc, type Row, type Search } from "@/lib/data";
import { addDays, day, isDate, monthStart, today } from "@/lib/dates";
import { fromSen, rm, toSen } from "@/lib/money";
import { scanData } from "@/lib/reconcile-scan";
import { notFound } from "next/navigation";
export default async function Bank({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const a = await requireAccess("banking.view"), { id } = await params, sp = await searchParams, d = await db(); if (!isId(id)) notFound();
  const b = await one(d.from("bank_accounts").select("*").eq("id", id).single()), tab = ["statement", "reconcile"].includes(sp.tab ?? "") ? sp.tab! : "", page = pageOf(sp.page);
  const now = await rpc("reconciliation_preview", { p_business: a.businessId, p_bank: id, p_end: today() }), rec = can(a, "banking.reconcile"), base = `/banking/${id}`;
  const signed = (r: Row) => Number(r.credit) - Number(r.debit), money = (n: number) => `${n > 0 ? "+" : ""}${rm(n)}`;
  let body;
  if (tab === "statement") {
    const { rows: list, total } = await paged(d.from("bank_transactions").select("*", { count: "exact" }).eq("bank_account_id", id).order("transaction_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page)));
    body = <><DataTable label="Statement lines" rows={list} id={(r) => r.id} empty="No statement imported yet." cols={[{ label: "Description", cell: (r) => r.description || "No description", on: "title" }, { label: "Date", cell: (r) => day(r.transaction_date), on: "sub" }, { label: "Status", cell: (r) => <Status value={r.reconciliation_status} /> }, { label: "Undo", cell: (r) => rec && ["matched", "ignored"].includes(r.reconciliation_status) ? <QuickButton op="set_bank_line" data={{ bank_transaction_id: r.id, action: r.reconciliation_status === "matched" ? "unmatch" : "restore" }} size="sm" variant="ghost">Undo</QuickButton> : "" }, { label: "Amount", cell: (r) => money(signed(r)), num: true, on: "value" }]} /><Pager page={page} size={SIZE} total={total} params={sp} base={base} /></>;
  } else if (tab === "reconcile") {
    const done = await rows(d.from("bank_reconciliations").select("*").eq("bank_account_id", id).order("period_end", { ascending: false }).order("completed_at", { ascending: false }));
    const last = done.find((x) => x.status === "completed"), start = last ? addDays(last.period_end, 1) : b.opening_date, lastMonth = addDays(monthStart(today()), -1), end = isDate(sp.to) ? sp.to : lastMonth >= start ? lastMonth : today();
    const x = await rpc("reconciliation_preview", { p_business: a.businessId, p_bank: id, p_end: end }), out = (x.outstanding ?? []) as Row[];
    // the statement's closing balance, when a scan has just read it
    const closing = sp.closing && toSen(sp.closing) !== null ? sp.closing : "";
    const [scan, cats, acts, areas, pay] = rec ? await Promise.all([scanData(id, start, end, today(), await rpc<Row[]>("bank_open_lines", { p_business: a.businessId, p_bank: id })), rows(d.from("expense_categories").select("id, default_activity_code, use_purchases").eq("is_active", true)), expenseCategories(), activities(), payChoices(a)]) : [null, [], [], [], null];
    const need = scan?.payments.filter((p) => p.state !== "statement") ?? [], have = need.filter((p) => p.state === "proof").length;
    body = <>
      {can(a, "banking.manage") && <ScanStatement bankId={id} />}
      {scan && can(a, "expenses.create") && <div className="my-4"><ScanReceipts bankId={id} bank={scan.bank} booked={scan.booked} entries={scan.entries} canRecord choices={{ method: (pay?.methods.find((m) => m.value === "bank_transfer") ?? pay?.methods[0])?.value ?? "", activities: areas.map((c) => ({ value: c.code as string, label: c.name as string })), categories: acts.flatMap((c) => { const row = cats.find((y) => y.id === c.value); return row && !row.use_purchases ? [{ value: c.value, label: c.label, activity: (row.default_activity_code ?? "") as string }] : []; }) }} /></div>}
      {need.length > 0 && <Section title={`Receipt check: ${have} of ${need.length} ${need.length === 1 ? "payment has" : "payments have"} a receipt`}>
        <ul className="divide-y rounded-xl border bg-card">{need.map((p) => <li key={p.id} className="space-y-2 px-4 py-3" data-payment={p.state}>
          <div className="flex justify-between gap-3 text-sm"><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{p.description}</span><span className="text-muted-foreground">{day(p.date)}</span></span><span className="shrink-0 text-right"><span className="num block font-semibold">{rm(fromSen(p.amount))}</span><Status value={p.state === "proof" ? "matched" : "unmatched"} label={p.state === "proof" ? "Receipt kept" : p.state === "missing" ? "No receipt" : "Not matched"} /></span></div>
          {p.attach && <details><summary className="min-h-9 cursor-pointer content-center text-sm font-semibold text-primary">Add the receipt for {p.attach.label}</summary><div className="pt-2"><AddFile type={p.attach.type} reference={p.attach.reference} id={p.attach.id} /></div></details>}
        </li>)}</ul></Section>}
      <div className="mt-4 rounded-xl border bg-card p-4"><h2 className="text-base font-semibold">Reconcile up to {day(end)}</h2>
        <form className="mt-3 flex flex-wrap items-end gap-2" action={base}><input type="hidden" name="tab" value="reconcile" /><label className="text-sm font-medium">Statement end date<input type="date" name="to" max={today()} defaultValue={end} className="mt-1.5 block min-h-11 rounded-lg border border-input bg-card px-3 text-base sm:text-sm" /></label><button className="min-h-11 rounded-lg border bg-card px-4 text-sm font-semibold hover:bg-muted">Show</button></form>
        <dl className="mt-4 grid grid-cols-2 gap-4 text-sm"><div><dt className="text-muted-foreground">Matched balance</dt><dd className="num text-lg font-semibold">{rm(x.reconciled_balance)}</dd></div><div><dt className="text-muted-foreground">Balance in your accounts</dt><dd className="num text-lg font-semibold">{rm(x.ledger_balance)}</dd></div></dl>
        {x.unmatched_lines > 0 && <Alert className="mt-4">{x.unmatched_lines} statement {x.unmatched_lines === 1 ? "line is" : "lines are"} not matched yet. <Link className="font-semibold underline" href={base}>Match them first</Link>.</Alert>}
        {rec && x.unmatched_lines === 0 && <div className="mt-4"><FormDialog op="complete_reconciliation" title="Finish this reconciliation" button="Finish reconciliation" submit="Finish" description={`The closing balance on the bank statement must equal the matched balance, ${rm(x.reconciled_balance)}.`} fixed={{ bank_account_id: id, period_start: start, period_end: end }} initial={{ statement_balance: closing }} fields={[{ name: "statement_balance", label: "Closing balance on the statement (RM)", required: true, placeholder: "0.00" }]} /></div>}
      </div>
      {out.length > 0 && <Section title="In your accounts, not on the statement yet"><DataTable label="Outstanding" rows={out.map((o, i) => ({ ...o, k: String(i) }) as Row)} id={(r) => r.k} cols={[{ label: "Description", cell: (r) => r.description, on: "title" }, { label: "Date", cell: (r) => [r.date && day(r.date), r.journal_number].filter(Boolean).join(" · "), on: "sub" }, { label: "Amount", cell: (r) => money(Number(r.amount)), num: true, on: "value" }]} /></Section>}
      <Section title="History"><DataTable label="History" rows={done} id={(r) => r.id} empty="Nothing reconciled yet." cols={[{ label: "Period", cell: (r) => `${day(r.period_start)} to ${day(r.period_end)}`, on: "title" }, { label: "Status", cell: (r) => <Status value={r.status} /> }, { label: "Reopen", cell: (r) => rec && r.id === last?.id ? <QuickButton op="reopen_reconciliation" data={{ id: r.id }} size="sm" variant="ghost">Reopen</QuickButton> : "" }, { label: "Closing balance", cell: (r) => rm(r.statement_balance), num: true, on: "value" }]} /></Section>
    </>;
  } else {
    const [lines, sug, acts, accs] = await Promise.all([rows(d.from("bank_transactions").select("*").eq("bank_account_id", id).eq("reconciliation_status", "unmatched").order("transaction_date").limit(100)), rpc<Row[]>("bank_suggestions", { p_business: a.businessId, p_bank: id }), activityOptions(), rec ? rows(d.from("accounts").select("id, account_code, account_name, report_group").eq("is_active", true).eq("is_control", false).order("account_code")) : []]);
    // free ledger lines, for one statement line that covers several entries
    const free = rec && lines.length ? await rpc<Row[]>("bank_open_lines", { p_business: a.businessId, p_bank: id }) : [];
    const pick = accs.filter((x) => ["operating_expense", "other_income", "equity", "current_liability"].includes(x.report_group)).map((x) => ({ value: x.id, label: `${x.account_code} ${x.account_name}` }));
    body = <>
      {can(a, "banking.manage") && <ImportStatement bankId={id} />}
      <Section title={lines.length ? `${lines.length} ${lines.length === 1 ? "line" : "lines"} to match` : "Matching"}>
        {!lines.length ? <Empty>Every statement line is matched. Import a statement to go on.</Empty> : <ul className="space-y-3">{lines.map((l) => { const s = sug.filter((x) => x.bank_transaction_id === l.id).slice(0, 3), n = signed(l), side = free.filter((x) => Math.sign(Number(x.amount)) === Math.sign(n)); return (
          <li key={l.id} className="rounded-xl border bg-card p-4" data-bank-line><div className="flex justify-between gap-3"><div className="min-w-0"><p className="font-medium [overflow-wrap:anywhere]">{l.description || "No description"}</p><p className="text-sm text-muted-foreground">{day(l.transaction_date)}</p></div><p className="num shrink-0 font-semibold">{money(n)}</p></div>
            {s.length > 0 && <ul className="mt-3 divide-y rounded-lg bg-muted/60">{s.map((x) => <li key={x.journal_line_id} className="flex items-center gap-3 px-3 py-2 text-sm"><span className="min-w-0 flex-1"><span className="block [overflow-wrap:anywhere]">{x.description}</span><span className="text-xs text-muted-foreground">{day(x.transaction_date)} · {x.journal_number}</span></span>{rec && <QuickButton op="match_bank" data={{ bank_transaction_id: l.id, line_ids: [x.journal_line_id] }} size="sm">Match</QuickButton>}</li>)}</ul>}
            {rec && <div className="mt-3 flex flex-wrap gap-2">
              {side.length > 1 && <FormDialog op="match_bank" title="Match several entries" button="Match several" size="sm" variant="outline" submit="Match" description={`Choose entries that add up to exactly ${rm(n)}. For example, a card settlement that covers several sales.`} fixed={{ bank_transaction_id: l.id }} fields={[{ name: "line_ids", label: "Entries", type: "multi", required: true, options: side.map((x) => ({ value: x.journal_line_id, label: `${rm(x.amount)} · ${day(x.transaction_date)} · ${x.description}` })) }]} />}
              <FormDialog op="record_bank_line" title="Record this bank line" button={s.length ? "It is something else" : "Record it"} size="sm" variant="outline" submit="Record" description="For bank charges, interest and other items that are only on the statement. It posts one entry and matches it. For a customer payment or an expense with a receipt, record that in its own page and match it here." fixed={{ bank_transaction_id: l.id }} initial={{ description: l.description, activity_id: "GEN", account_id: accs.find((x) => x.account_code === (n < 0 ? "6500" : "4900"))?.id ?? "" }} fields={[{ name: "account_id", label: "Account", type: "select", options: pick, required: true }, { name: "activity_id", label: "Activity", type: "select", options: acts, required: true }, { name: "description", label: "Description" }]} />
              <QuickButton op="set_bank_line" data={{ bank_transaction_id: l.id, action: "ignore" }} size="sm" variant="ghost">Ignore</QuickButton></div>}
          </li>); })}</ul>}
      </Section></>;
  }
  return (
    <>
      <PageHead title={b.account_name} sub={[words(b.kind), b.bank_name, b.account_number_masked].filter(Boolean).join(" · ")} back={{ href: "/banking", label: "Banking" }}>{can(a, "banking.manage") && <FormDialog op="save_bank_account" title="Edit account" button="Edit" variant="outline" fixed={{ id }} fields={[{ name: "account_name", label: "Name", required: true }, { name: "bank_name", label: "Bank" }, { name: "account_number", label: "New account number", hint: "Empty = keep it. Only the last 4 digits are kept" }, { name: "is_active", label: "Active", type: "check" }]} initial={{ account_name: b.account_name, bank_name: b.bank_name ?? "", is_active: b.is_active }} />}</PageHead>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Balance in your accounts" value={rm(now.ledger_balance)} /><Stat label="Statement lines to match" value={now.unmatched_lines} /></div>
      <Tabs base={base} current={tab} tabs={[["", "Match"], ["statement", "Statement lines"], ["reconcile", "Reconcile"]]} />{body}
    </>
  );
}
