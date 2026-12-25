import type { Metadata } from "next";
import Link from "next/link";
import { BalanceLine } from "@/components/data/charts";
import { DataTable, PageHead, Section, Tabs } from "@/components/data/table";
import { TargetBar } from "@/components/data/target-bar";
import { UpdateNeeded } from "@/components/data/update-needed";
import { FormDialog } from "@/components/form/form-dialog";
import type { Field } from "@/components/form/fields";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { newer, type Row, type Search } from "@/lib/data";
import { addDays, day, monthName, today } from "@/lib/dates";
import { rm } from "@/lib/money";
import { weeks, type PlanEvent } from "@/lib/plan";
export const metadata: Metadata = { title: "Plan ahead" };
const PATH: Record<string, string> = { invoice: "/invoices/", purchase: "/purchases/", expense: "/expenses/" };
export default async function Plan({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("finance.view"), sp = await searchParams, tab = sp.tab === "targets" ? "targets" : "", set = can(a, "settings.manage");
  const x = tab ? null : await newer("business_plan", { p_business: a.businessId }), g = tab ? await newer("report_targets", { p_business: a.businessId, p_month: today() }) : null;
  let body, action;
  if (!x && !g) body = <UpdateNeeded />;
  else if (g) {
    const all = g.rows as Row[], shown = all.filter((r) => Number(r.target) > 0 || r.kind === "revenue");
    const fields: Field[] = all.map((r) => ({ name: `${r.kind}:${r.ref}`, label: `${r.kind === "revenue" ? "Income" : "Limit"}: ${r.name}`, type: "money", hint: Number(r.usual) > 0 ? `Usually ${rm(r.usual)} a month` : undefined }));
    if (set) action = <FormDialog op="save_targets" title="Monthly targets" button={all.some((r) => Number(r.target) > 0) ? "Change targets" : "Set targets"} description="The same every month. Leave a box empty for no target." fields={fields} pairs="items" initial={Object.fromEntries(all.map((r) => [`${r.kind}:${r.ref}`, Number(r.target) > 0 ? Number(r.target).toFixed(2) : ""]))} />;
    const block = (kind: "revenue" | "expense", title: string) => { const l = shown.filter((r) => r.kind === kind); return l.length > 0 && <Section title={title} className="first:mt-0"><div className="space-y-5 rounded-xl border bg-card p-4">{l.map((r) => <TargetBar key={r.ref} name={r.name} kind={kind} actual={Number(r.actual)} target={Number(r.target)} usual={Number(r.usual)} gone={g.gone} days={g.days} />)}</div></Section>; };
    body = <><p className="mb-4 text-sm text-muted-foreground">{monthName(today())}, day {g.gone} of {g.days}. The small line on each bar shows how much of the month has passed.</p>{block("revenue", "Income")}{block("expense", "Spending limits")}
      {!all.some((r) => r.kind === "expense" && Number(r.target) > 0) && <p className="mt-4 text-sm text-muted-foreground">No spending limits yet. Set one for the costs that tend to grow.</p>}
      <Link href="/reports/targets" className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">Earlier months</Link></>;
  } else if (x) {
    const ev = x.events as PlanEvent[], w = weeks(x.today, x.to, x.cash, ev), safe = Number(x.safe), soon = ev.filter((e) => e.date <= addDays(x.today, 30)), end = w.weeks.at(-1)!;
    const parts: [string, string, number][] = ([["Money in bank and cash", "", x.cash], ["Bills you still have to pay", "", -x.owe], ["SST collected, not yours", "", -x.sst], ["Lessons paid for, not given yet", "You may have to give it back", -x.held], ["Deposits and credit of customers", "", -x.deposits], [`Kept aside for tax (${Number(x.tax_percent)}% of this year's profit)`, "", -x.tax], [`Reserve: ${Number(x.reserve_months)} ${Number(x.reserve_months) === 1 ? "month" : "months"} of costs`, `A normal month costs about ${rm(x.month_cost)}`, -x.buffer]] as [string, string, number][]).filter(([, , v], i) => i === 0 || Number(v) !== 0);
    if (set) action = <FormDialog op="save_plan" title="What to keep in the business" button="Change the reserve" variant="outline" fields={[{ name: "tax_reserve_percent", label: "Keep aside for income tax (% of profit)", required: true, hint: "Ask your tax agent what fits you. 0 = nothing is kept aside here." }, { name: "reserve_months", label: "Months of normal costs to keep", required: true, hint: "1 to 3 is common for a small business" }]} initial={{ tax_reserve_percent: String(Number(x.tax_percent)), reserve_months: String(Number(x.reserve_months)) }} />;
    body = <>
      <section className="gold-line rounded-2xl bg-brand p-5 text-white sm:p-6" aria-label="Safe to take out"><p className="text-sm text-white/75">Safe to take out today</p><p className="num mt-1 text-3xl font-semibold tracking-tight sm:text-4xl" data-safe>{rm(Math.max(0, safe).toFixed(2))}</p><p className="mt-1 text-sm text-white/75">{safe > 0 ? "What is left after everything the business owes and the reserve." : `Leave the money in. You are ${rm(Math.abs(safe).toFixed(2))} short of covering everything below.`}</p>
        <dl className="mt-4 space-y-2 border-t border-white/20 pt-4 text-sm">{parts.map(([k, n, v]) => <div key={k} className="flex justify-between gap-4"><dt className="min-w-0 text-white/85">{k}{n && <span className="block text-xs text-white/65">{n}</span>}</dt><dd className="num shrink-0 font-medium">{rm(v)}</dd></div>)}</dl></section>
      {w.low.balance < 0 ? <Alert variant="error" className="mt-4">With what is known now, the money runs out around {day(w.low.date)} (short by {rm(Math.abs(w.low.balance).toFixed(2))}). Collect what is owed, or move a bill.</Alert> : Number(x.month_cost) > 0 && w.low.balance < Number(x.month_cost) && <Alert variant="warning" className="mt-4">The lowest point is {rm(w.low.balance.toFixed(2))} on {day(w.low.date)}. That is less than one normal month of costs.</Alert>}
      <div className="mt-4"><BalanceLine title="Money in the next 3 months" note={`If nothing new is sold. ${rm(end.balance.toFixed(2))} left on ${day(end.end)}`} name="Money left" rows={[{ label: "Today", full: "Today", balance: Number(x.cash) }, ...w.weeks.map((k) => ({ label: `${Number(k.end.slice(8))} ${monthName(k.end).slice(0, 3)}`, full: `Up to ${day(k.end)}`, balance: k.balance }))]} /></div>
      {Number(x.overdue_in) > 0 && <p className="mt-3 text-sm text-muted-foreground">{rm(x.overdue_in)} is overdue from customers. It is not counted here, because nobody knows when it comes. {can(a, "payments.record") && <Link href="/owed" className="font-medium text-primary underline">Remind them</Link>}</p>}
      <Section title="Next 30 days" action={can(a, "expenses.view") && <Button asChild variant="outline" size="sm"><Link href="/expenses/regular">Regular bills</Link></Button>}><DataTable label="Next 30 days" rows={soon} id={(e) => `${e.kind}${e.id}${e.date}`} href={(e) => (e.kind === "regular" ? (can(a, "expenses.view") ? "/expenses/regular" : null) : PATH[e.kind] + e.id)} empty="Nothing is due in the next 30 days." cols={[{ label: "What", cell: (e) => e.label, on: "title" }, { label: "Date", cell: (e) => day(e.date), on: "sub" }, { label: "Kind", cell: (e) => ({ invoice: "Money in", purchase: "Purchase", expense: "Expense", regular: "Regular bill" })[e.kind] }, { label: "Number", cell: (e) => e.number }, { label: "Amount", cell: (e) => <span className={Number(e.amount) > 0 ? "text-success" : undefined}>{Number(e.amount) > 0 ? "+" : ""}{rm(e.amount)}</span>, num: true, on: "value" }]} /></Section>
      <p className="mt-4 text-xs text-muted-foreground">Worked out from unpaid invoices, unpaid bills and regular bills in this portal. It does not guess new sales, new lessons or costs you have not entered. It is a guide, not tax or financial advice.</p>
    </>;
  }
  return <><PageHead title="Plan ahead" sub={tab ? "What you want to reach this month" : "What is really yours, and what is coming"}>{action}</PageHead><Tabs base="/plan" current={tab} tabs={[["", "Money ahead"], ["targets", "Targets"]]} />{body}</>;
}
