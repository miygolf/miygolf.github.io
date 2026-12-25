import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, ChevronRight, Circle, CircleAlert, Lock } from "lucide-react";
import { Filters } from "@/components/data/filters";
import { PageHead, Section } from "@/components/data/table";
import { UpdateNeeded } from "@/components/data/update-needed";
import { FormDialog } from "@/components/form/form-dialog";
import { DocButtons } from "@/components/form/share";
import { Alert } from "@/components/ui/alert";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { newer, type Row, type Search } from "@/lib/data";
import { addMonths, day, isDate, monthName, monthStart, today } from "@/lib/dates";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Month end" };
interface Step { name: string; open: number; done: string; todo: string; href?: string; soft?: boolean; note?: string }
export default async function MonthEnd({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("accounting.view"), sp = await searchParams, now = monthStart(today()), months = Array.from({ length: 13 }, (_, i) => addMonths(now, -i));
  const month = isDate(sp.m) && months.includes(sp.m) ? sp.m : months[1]!, x = await newer("month_end", { p_business: a.businessId, p_month: month }), name = monthName(month);
  const head = (more?: React.ReactNode) => <><PageHead title="Month end" sub={`Finish ${name} step by step, then close it`}>{more}</PageHead><Filters selects={[{ name: "m", label: "Month", start: month, options: months.map((m) => [m, monthName(m)]) }]} /></>;
  if (!x) return <>{head()}<UpdateNeeded /></>;
  const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`, dates = `p=custom&from=${x.month}&to=${x.end}`, banks = x.banks as Row[];
  const steps: Step[] = [
    ...(a.role === "owner" && x.link > 0 ? [{ name: "Coaching from MIY portal", open: x.link, done: "", todo: `${n(x.link, "record needs", "records need")} your answer`, href: "/coaching/link" }] : []),
    { name: "Lessons", open: x.lessons, done: "Every lesson of the month is marked", todo: `${n(x.lessons, "lesson is", "lessons are")} still marked as booked`, href: can(a, "coaching.view") ? "/coaching" : undefined },
    { name: "Expenses approved", open: x.expenses, done: "Nothing is waiting for approval", todo: `${n(x.expenses, "expense waits", "expenses wait")} for approval`, href: "/expenses?status=pending" },
    { name: "Regular bills recorded", open: x.regular, done: "All recorded", todo: `${n(x.regular, "bill was", "bills were")} due and not recorded or skipped`, href: "/expenses/regular" },
    { name: "Receipts", open: x.receipts, soft: true, done: "Every expense has a receipt", todo: `${n(x.receipts, "expense has", "expenses have")} no receipt yet`, href: `/expenses?status=no_receipt&${dates}` },
    ...banks.map((b): Step => (!b.lines && b.moved && !b.reconciled ? { name: `Statement: ${b.name}`, open: 1, soft: true, done: "", todo: "No statement lines for this month yet. Import the bank statement to check it", href: `/banking/${b.id}` } : { name: `Statement: ${b.name}`, open: b.unmatched || (b.lines && !b.reconciled ? 1 : 0), soft: !b.unmatched, done: b.reconciled ? "Reconciled with the bank" : "Nothing moved in this month", todo: b.unmatched ? `${n(b.unmatched, "line is", "lines are")} not matched` : "All lines are matched. Finish the reconciliation", href: `/banking/${b.id}` })),
    ...(Number(x.stock) > 0 ? [{ name: "Stock count", open: x.counted ? 0 : 1, soft: true, done: "Counted", todo: `Stock of ${rm(x.stock)} was not counted at the end of the month`, href: can(a, "inventory.view") ? "/inventory?tab=counts" : undefined }] : []),
    ...(x.depreciation > 0 ? [{ name: "Depreciation", open: x.depreciation, soft: true, done: "", todo: `${n(x.depreciation, "asset has", "assets have")} no depreciation for this month`, href: can(a, "tax.view") ? "/tax?tab=assets" : undefined }] : []),
    { name: "Manual journals", open: x.journals, done: "None are waiting", todo: `${n(x.journals, "journal waits", "journals wait")} for approval`, href: "/accounting?tab=journals&status=pending" },
    { name: "Books check", open: x.books ? 0 : 1, done: "The books agree", todo: "Something does not agree", href: "/accounting?tab=check" },
  ];
  const must = steps.filter((s) => s.open && !s.soft).length, soft = steps.filter((s) => s.open && s.soft).length, r = x.result as Row, b = x.before as Row, cmp = (k: string) => Number(r[k]) - Number(b[k]);
  return (
    <>
      {head(can(a, "reports.export") && can(a, "reports.view") && <DocButtons url={`/api/export/month-pack?${dates}&format=pdf`} file={`Month pack ${name}.pdf`} text={`Accounts of ${a.name} for ${name}`} />)}
      {x.closed ? <Alert variant="success" className="mb-4"><b className="font-semibold">{name} is closed.</b> Nothing can be posted with a date in it. {can(a, "periods.manage") && <Link href="/accounting?tab=periods" className="font-medium underline">Reopen it</Link>}</Alert> : !x.over && <Alert className="mb-4">{name} is not over yet. You can already tidy up, and close it from {day(addMonths(month, 1))}.</Alert>}
      <section className="rounded-xl border bg-card p-4"><h2 className="text-sm font-semibold">Result of {name}</h2><dl className="mt-3 grid grid-cols-3 gap-3 text-sm">{([["Revenue", "revenue", 1], ["Costs", "costs", -1], ["Net profit", "net_profit", 1]] as const).map(([k, f, good]) => { const v = f === "costs" ? Number(r.cogs) + Number(r.expenses) : Number(r[f]), c = f === "costs" ? cmp("cogs") + cmp("expenses") : cmp(f); return <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="num mt-0.5 font-semibold max-[380px]:text-xs">{rm(v.toFixed(2))}</dd>{Math.abs(c) >= 0.005 && <dd className={`num text-xs ${c * good > 0 ? "text-success" : "text-destructive"}`}>{c > 0 ? "+" : ""}{rm(c.toFixed(2)).replace("RM ", "")}</dd>}</div>; })}</dl><p className="mt-2 text-xs text-muted-foreground">Compared with {monthName(addMonths(month, -1))}. <Link href={`/reports/profit-loss?${dates}&cmp=before`} className="font-medium text-primary underline">See the details</Link></p></section>
      <Section title="Checklist" action={<span className="text-sm text-muted-foreground">{must + soft === 0 ? "All done" : [must > 0 && `${must} to do`, soft > 0 && `${soft} to look at`].filter(Boolean).join(", ")}</span>}>
        <ol className="divide-y overflow-hidden rounded-xl border bg-card">{steps.map((s) => { const Icon = !s.open ? CheckCircle2 : s.soft ? Circle : CircleAlert, line = <><Icon className={`mt-0.5 size-5 shrink-0 ${!s.open ? "text-success" : s.soft ? "text-warning" : "text-destructive"}`} aria-label={!s.open ? "Done" : s.soft ? "Look at this" : "To do"} /><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{s.name}</span><span className="block text-xs text-muted-foreground">{s.open ? s.todo : s.done}</span></span></>;
          return <li key={s.name}>{s.open && s.href ? <Link href={s.href} className="flex items-start gap-3 px-4 py-3 hover:bg-muted">{line}<ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /></Link> : <div className="flex items-start gap-3 px-4 py-3">{line}</div>}</li>; })}</ol>
      </Section>
      {!x.closed && x.over && can(a, "periods.manage") && <div className="mt-5 rounded-xl border bg-card p-4"><p className="flex items-center gap-2 text-sm font-semibold"><Lock className="size-4" aria-hidden /> Close {name}</p><p className="mb-3 mt-1 text-sm text-muted-foreground">{must ? `Finish the ${n(must, "point", "points")} marked in red first. You can still close it if you are sure.` : "Everything needed is done. Closing stops changes by mistake; you can reopen it later."}</p><FormDialog op="set_period_status" title={`Close ${name}?`} button={`Close ${name}`} variant={must ? "outline" : "default"} submit="Close the month" description={must ? `${n(must, "point is", "points are")} still open. After closing, nothing can be posted with a date in ${name}.` : `After closing, nothing can be posted with a date in ${name}. You can reopen it with a reason.`} fixed={{ month, close: true }} /></div>}
    </>
  );
}
