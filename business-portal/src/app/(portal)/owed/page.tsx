import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHead, Stat, Tabs } from "@/components/data/table";
import { UpdateNeeded } from "@/components/data/update-needed";
import { FormDialog } from "@/components/form/form-dialog";
import { Remind } from "@/components/form/remind";
import { Badge } from "@/components/ui/badge";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, newer, payChoices, rows, type Row, type Search } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { moneyFields, moneyInitial } from "@/lib/forms";
import { addSen, fromSen, rm } from "@/lib/money";
export const metadata: Metadata = { title: "Money owed" };
export default async function MoneyOwed({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("payments.record"), sp = await searchParams, tab = sp.tab === "all" ? "all" : "";
  const [all, set, pay] = await Promise.all([newer<Row[]>("customers_owing", { p_business: a.businessId }), rows((await db()).from("business_settings").select("payment_instructions")), payChoices(a)]);
  if (!all) return <><PageHead title="Money owed" /><UpdateNeeded /></>;
  const late = all.filter((c) => Number(c.overdue) > 0), list = tab ? all : late, sum = (l: Row[], k: string) => rm(fromSen(addSen(l.map((c) => c[k]))));
  return (
    <>
      <PageHead title="Money owed" sub="Who still has to pay you, oldest first" />
      <div className="mb-4 grid grid-cols-2 gap-3"><Stat label="Overdue" value={sum(late, "overdue")} note={`${late.length} ${late.length === 1 ? "customer" : "customers"}`} tone={late.length ? "bad" : undefined} /><Stat label="All unpaid" value={sum(all, "total")} note={`${all.length} ${all.length === 1 ? "customer" : "customers"}`} /></div>
      <Tabs base="/owed" current={tab} tabs={[["", `Overdue (${late.length})`], ["all", `All unpaid (${all.length})`]]} />
      {!list.length && <Empty>{all.length ? "Nobody is late. Well done." : "Everybody has paid."}</Empty>}
      <ul className="space-y-3">
        {list.map((c) => {
          const inv = c.invoices as Row[], here = inv.filter((i) => !i.coach_link), there = inv.length - here.length, left = fromSen(addSen(here.map((i) => i.balance)));
          return (
            <li key={c.id} className="rounded-xl border bg-card p-4" data-customer={c.name}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><h2 className="font-semibold [overflow-wrap:anywhere]">{can(a, "customers.view") ? <Link href={`/customers/${c.id}`} className="hover:underline">{c.name}</Link> : c.name}</h2><p className="text-sm text-muted-foreground">{c.phone ?? "No phone number"}</p></div>
                <div className="shrink-0 text-right"><p className="num text-lg font-semibold">{rm(c.total)}</p>{c.days > 0 ? <Badge variant={c.days > 30 ? "danger" : "warning"}>{c.days} {c.days === 1 ? "day" : "days"} late</Badge> : <Badge variant="neutral">Due {day(c.oldest)}</Badge>}</div>
              </div>
              <ul className="mt-3 divide-y border-y text-sm">{inv.map((i) => <li key={i.id}><Link href={`/invoices/${i.id}`} className="flex min-h-11 items-center justify-between gap-3 py-1.5 hover:underline"><span className="min-w-0"><span className="block font-medium">{i.number}</span><span className={i.due < today() ? "block text-xs text-destructive" : "block text-xs text-muted-foreground"}>Due {day(i.due)}</span></span><span className="num shrink-0">{rm(i.balance)}</span></Link></li>)}</ul>
              {Number(c.credit) > 0 && <p className="mt-2 text-xs text-muted-foreground">{rm(c.credit)} of theirs is already with you. Open an invoice to use it before you ask for money.</p>}
              {there > 0 && <p className="mt-2 text-xs text-muted-foreground">{here.length ? `${there} of these belong to` : "This belongs to"} your coaching in MIY portal. Record that payment there and it arrives here by itself.</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {!c.is_walk_in && <Remind business={a.name} pay={set[0]?.payment_instructions ?? ""} customer={{ id: c.id, name: c.name, phone: c.phone, total: Number(c.total).toFixed(2), days: c.days, reminders: Number(c.reminders), invoices: inv.map((i) => ({ number: i.number, due: i.due, balance: Number(i.balance).toFixed(2) })) }} />}
                {here.length > 0 && <FormDialog op="receive_payment" title={`Payment from ${c.name}`} button="Record payment" size="sm" variant="outline" description={here.length > 1 ? "The oldest invoice is paid first. Anything above the total is kept as a deposit." : "Anything above the balance is kept as a deposit."} fixed={{ customer_id: c.id, activity_id: here[0]!.activity }} fields={moneyFields(pay, "Into account")} initial={moneyInitial(pay, today(), left)} invoices={here.map((i) => ({ id: i.id, owed: Number(i.balance).toFixed(2) }))} />}
                <span className="text-xs text-muted-foreground">{c.reminded_at ? `Reminded ${day(new Date(new Date(c.reminded_at).getTime() + 8 * 3600000).toISOString())}${c.reminders > 1 ? `, ${c.reminders} times` : ""}` : "Not reminded yet"}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
