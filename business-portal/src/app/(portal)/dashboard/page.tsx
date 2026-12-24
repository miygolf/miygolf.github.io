import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/data/refresh";
import { MonthChart, RankBars } from "@/components/data/charts";
import { Filters } from "@/components/data/filters";
import { DataTable, PageHead, Section, Stat } from "@/components/data/table";
import { InstallPrompt } from "@/components/pwa/pwa";
import { Alert } from "@/components/ui/alert";
import { Activity, Status } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { navFor } from "@/lib/nav";
import { db, rows, rpc, type Row, type Search } from "@/lib/data";
import { PERIODS, dateTime, day, monthName, period, today } from "@/lib/dates";
import { qty, rm } from "@/lib/money";
import { redirect } from "next/navigation";
export const metadata: Metadata = { title: "Dashboard" };
const COLOR: Record<string, string> = { COACH: "var(--c1)", NEW: "var(--c2)", PRE: "var(--c3)", GEN: "var(--c4)" };
export default async function Dashboard({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess(), sp = await searchParams;
  if (!can(a, "dashboard.view")) redirect(navFor(a)[0]?.href ?? "/more");
  const fy = (await rows((await db()).from("businesses").select("financial_year_start")))[0]?.financial_year_start ?? 1, r = period(sp.p ?? "month", sp.from, sp.to, fy);
  const x = await rpc("dashboard", { p_business: a.businessId, p_from: r.from, p_to: r.to }), f = x.finance as Row | undefined, inv = x.inventory as Row | undefined;
  const label = r.period === "custom" ? `${day(r.from)} to ${day(r.to)}` : PERIODS.find(([k]) => k === r.period)?.[1] ?? "";
  const months = (f?.monthly ?? []).map((m: Row) => ({ ...m, label: monthName(`${m.month}-01`).slice(0, 3), full: monthName(`${m.month}-01`) }));
  const diff = f && Number(f.previous.revenue) > 0 ? Math.round(((f.period.revenue - f.previous.revenue) / f.previous.revenue) * 100) : null;
  const doc: Record<string, string> = { purchase: "/purchases/", expense: "/expenses/" };
  return (
    <>
      <AutoRefresh /><PageHead title={`${greeting()}, ${a.fullName.split(" ")[0]}`} sub={day(today())} /><InstallPrompt />
      {(x.pending_expenses > 0 || x.pending_journals > 0) && <Alert className="mb-4">{[x.pending_expenses > 0 && <Link key="e" className="font-semibold underline" href="/expenses?status=pending">{x.pending_expenses} {x.pending_expenses === 1 ? "expense" : "expenses"} to approve</Link>, x.pending_journals > 0 && <Link key="j" className="font-semibold underline" href="/accounting?tab=journals">{x.pending_journals} {x.pending_journals === 1 ? "journal" : "journals"} to approve</Link>].filter(Boolean).map((y, i) => <span key={i}>{i > 0 && ", "}{y}</span>)}</Alert>}
      {f && <>
        <Filters period={r.period} from={r.from} to={r.to} />
        <section aria-label={label} className="rounded-2xl bg-primary p-5 text-primary-foreground sm:p-6">
          <p className="text-sm text-white/75">Net profit, {label.toLowerCase()}</p><p className="num mt-1 text-3xl font-semibold tracking-tight sm:text-4xl" data-net-profit>{rm(f.period.net_profit)}</p>
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-white/20 pt-4 sm:grid-cols-4">{([["Revenue", rm(f.period.revenue), diff === null ? null : `${diff > 0 ? "+" : ""}${diff}% on the period before`], ["Gross profit", rm(f.period.gross_profit), f.period.gross_margin === null ? null : `${f.period.gross_margin}% margin`], ["Operating expenses", rm(f.period.expenses), null], ["Net margin", f.period.net_margin === null ? "-" : `${f.period.net_margin}%`, null]] as [string, string, string | null][]).map(([k, v, n]) => <div key={k} className="min-w-0"><dt className="text-xs text-white/70">{k}</dt><dd className="num mt-0.5 text-base font-semibold sm:text-lg">{v}</dd>{n && <dd className="text-xs text-white/70">{n}</dd>}</div>)}</dl>
        </section>
        <div className="mt-3 overflow-hidden rounded-xl border bg-card"><table className="w-full text-sm"><thead className="bg-muted/60 text-xs text-muted-foreground"><tr><th scope="col" className="px-4 py-2 text-left font-medium"><span className="sr-only">Period</span></th><th scope="col" className="px-2 py-2 text-right font-medium">Revenue</th><th scope="col" className="px-2 py-2 text-right font-medium">All costs</th><th scope="col" className="px-4 py-2 text-right font-medium">Net profit</th></tr></thead><tbody className="divide-y">{([["Today", f.today], ["Month", f.month], ["Year", f.year]] as [string, Row][]).map(([k, v]) => <tr key={k}><th scope="row" className="px-4 py-2.5 text-left font-medium">{k}</th><td className="num px-2 text-right">{bare(v.revenue)}</td><td className="num px-2 text-right">{bare(Number(v.expenses) + Number(v.cogs))}</td><td className="num px-4 text-right font-semibold">{bare(v.net_profit)}</td></tr>)}</tbody></table></div>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Bank" value={rm(f.cash.bank)} href={can(a, "banking.view") ? "/banking" : undefined} /><Stat label="Cash" value={rm(f.cash.cash)} href={can(a, "banking.view") ? "/banking" : undefined} /><Stat label="Customers owe you" value={rm(f.receivable.total)} note={`${f.receivable.count} ${f.receivable.count === 1 ? "invoice" : "invoices"}${f.receivable.overdue_count > 0 ? `, ${rm(f.receivable.overdue)} overdue` : ""}`} tone={f.receivable.overdue_count > 0 ? "bad" : undefined} href="/invoices?status=open" /><Stat label="You owe" value={rm(f.payable)} note={Number(f.unearned) > 0 ? `Plus ${rm(f.unearned)} of prepaid lessons to give` : undefined} href={can(a, "reports.view") ? "/reports/payables" : undefined} /></div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <MonthChart title="Revenue and net profit" note="Last 12 months" rows={months} series={[{ key: "revenue", name: "Revenue", color: "var(--c1)" }, { key: "net_profit", name: "Net profit", color: "var(--c3)" }]} />
          <MonthChart title="Operating expenses" note="Last 12 months" rows={months} series={[{ key: "expenses", name: "Expenses", color: "var(--c2)" }]} />
          <RankBars title="Revenue by activity" note={label} name="Revenue" rows={(f.activities as Row[]).filter((y) => !y.is_shared && y.code !== "GEN").map((y) => ({ label: y.name, value: Number(y.revenue), color: COLOR[y.code] }))} />
          <RankBars title="Expenses by category" note={label} name="Expenses" rows={fold((f.expense_accounts as Row[]).map((y) => ({ label: y.name as string, value: Number(y.amount) })))} />
          <MonthChart title="Coaching revenue" note="Lessons given, last 12 months" rows={months} series={[{ key: "coaching", name: "Coaching", color: "var(--c1)" }]} />
          {x.top_products && <RankBars title="Top products" note={label} name="Revenue" rows={(x.top_products as Row[]).slice(0, 5).map((y) => ({ label: `${y.name} (${qty(y.quantity)})`, value: Number(y.revenue) }))} />}
        </div>
      </>}
      {inv && <Section title="Stock" action={<Link className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline" href="/inventory">Inventory</Link>}><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Stock value at cost" value={rm(inv.value)} note={`${qty(inv.quantity)} pcs unsold`} /><Stat label="New" value={rm(inv.new_value)} note={`${qty(inv.new_quantity)} pcs`} /><Stat label="Preloved" value={rm(inv.preloved_value)} note={`${qty(inv.preloved_quantity)} pcs`} /><Stat label="Low stock" value={inv.low_stock} tone={inv.low_stock > 0 ? "bad" : undefined} href="/inventory?status=low" note={(x.low_stock ?? []).slice(0, 2).map((y: Row) => y.name).join(", ") || undefined} /></div></Section>}
      {(x.lessons ?? []).length > 0 && <Section title="Next lessons" action={<Link className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline" href="/coaching">All lessons</Link>}><DataTable label="Next lessons" rows={(x.lessons as Row[]).slice(0, 5)} id={(y) => y.id} href={(y) => `/coaching/lessons/${y.id}`} cols={[{ label: "Student", cell: (y) => y.student, on: "title" }, { label: "Time", cell: (y) => dateTime(y.at ?? y.lesson_date ?? y.date), on: "sub" }, { label: "Coach", cell: (y) => y.coach ?? "" }, { label: "Location", cell: (y) => y.location ?? "" }]} /></Section>}
      {f && (f.obligations as Row[]).length > 0 && <Section title="Payments coming up"><DataTable label="Payments coming up" rows={(f.obligations as Row[]).slice(0, 6)} id={(y) => y.id} href={(y) => (doc[y.type] ? doc[y.type]! + y.id : null)} cols={[{ label: "To", cell: (y) => y.party ?? y.number, on: "title" }, { label: "Due", cell: (y) => `Due ${day(y.due)}`, on: "sub" }, { label: "Number", cell: (y) => y.number }, { label: "Status", cell: (y) => (y.due < today() ? <Status value="overdue" /> : "") }, { label: "Amount", cell: (y) => rm(y.balance), num: true, on: "value" }]} /></Section>}
      {(x.recent ?? []).length > 0 && <Section title="Recent transactions" action={<Link className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline" href="/transactions">All</Link>}><DataTable label="Recent transactions" rows={(x.recent as Row[]).slice(0, 6)} id={(y) => y.id} href={(y) => (can(a, "accounting.view", "transactions.create") ? `/transactions/${y.id}` : null)} cols={[{ label: "Description", cell: (y) => y.description, on: "title" }, { label: "Date", cell: (y) => day(y.date) }, { label: "Activity", cell: (y) => <Activity code={y.activity} /> }, { label: "Status", cell: (y) => (y.status === "reversed" ? <Status value="reversed" /> : "") }, { label: "Amount", cell: (y) => rm(y.total), num: true, on: "value" }]} /></Section>}
      {!f && !inv && !(x.lessons ?? []).length && <p className="text-sm text-muted-foreground">Nothing to show yet. Use the menu below to start.</p>}
    </>
  );
}
const bare = (v: number | string) => rm(v).replace("RM ", "");
const greeting = () => { const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", hour: "2-digit", hour12: false }).format(new Date())); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
/** The biggest five, the rest together. */
const fold = (l: { label: string; value: number }[]) => { const s = [...l].sort((x, y) => y.value - x.value); return s.length > 6 ? [...s.slice(0, 5), { label: "Everything else", value: s.slice(5).reduce((t, x) => t + x.value, 0) }] : s; };
