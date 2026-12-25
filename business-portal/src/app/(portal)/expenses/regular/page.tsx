import type { Metadata } from "next";
import { BillButtons, billFields } from "@/components/data/regular";
import { Empty, PageHead, Section } from "@/components/data/table";
import { UpdateNeeded } from "@/components/data/update-needed";
import { FormDialog } from "@/components/form/form-dialog";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { getLink } from "@/lib/coach/sync";
import { activityOptions, activities, db, expenseCategories, payChoices, suppliers, type Row } from "@/lib/data";
import { addDays, day, today } from "@/lib/dates";
import { initialFrom } from "@/lib/forms";
import { rm } from "@/lib/money";
import { EVERY } from "@/lib/plan";
export const metadata: Metadata = { title: "Regular bills" };
export default async function RegularBills() {
  const a = await requireAccess("expenses.view"), d = await db(), back = { href: "/expenses", label: "Expenses" };
  const { data, error } = await d.from("regular_bills").select("*, expense_categories(name)").order("next_due").order("name");
  if (error && ["PGRST200", "PGRST205", "42P01"].includes(error.code)) return <><PageHead title="Regular bills" back={back} /><UpdateNeeded /></>;
  if (error) throw new Error(`query ${error.code}`);
  const [categories, options, sup, pay, acts, { link }] = await Promise.all([expenseCategories(), activityOptions(), suppliers(), payChoices(a), activities(), getLink(a.businessId)]);
  const bills = (data ?? []) as Row[], on = bills.filter((b) => b.is_active), off = bills.filter((b) => !b.is_active), manage = can(a, "expenses.approve"), record = can(a, "expenses.create");
  const lists = { categories, activities: options, suppliers: sup, pay }, ef = billFields(lists, true), month = on.reduce((t, b) => t + Number(b.amount) / b.every_months, 0);
  const row = (b: Row) => (
    <li key={b.id} className="px-4 py-3.5" data-bill={b.name}>
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-medium [overflow-wrap:anywhere]">{b.name}</p><p className="text-sm text-muted-foreground">{EVERY.find(([k]) => k === String(b.every_months))?.[1]}, {b.expense_categories?.name}</p></div><p className="num shrink-0 font-semibold">{rm(b.amount)}</p></div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">{b.is_active ? <Badge variant={b.next_due < today() ? "danger" : b.next_due <= addDays(today(), 7) ? "warning" : "neutral"}>{b.next_due < today() ? "Was due" : "Due"} {day(b.next_due)}</Badge> : <Badge variant="neutral">Stopped</Badge>}{b.is_active && b.ends_on && <span className="text-xs text-muted-foreground">Until {day(b.ends_on)}</span>}
        <span className="ml-auto flex flex-wrap gap-2">{b.is_active && record && b.next_due <= addDays(today(), 31) && <BillButtons b={{ id: b.id, name: b.name, amount: b.amount, due: b.next_due }} />}{manage && <FormDialog op="save_regular_bill" title="Edit regular bill" button="Edit" size="sm" variant="outline" fixed={{ id: b.id }} fields={ef} initial={{ ...initialFrom(b, ef), activity_id: acts.find((x) => x.id === b.activity_id)?.code ?? "" }} />}</span></div>
    </li>);
  return (
    <>
      <PageHead title="Regular bills" sub="Bills that come back. You get a reminder, and one tap records it." back={back}>{manage && <FormDialog op="save_regular_bill" title="New regular bill" button="Add regular bill" openOn="bill" fields={billFields(lists)} initial={{ every_months: "1", next_due: today(), pay: pay.accounts.length ? "bank" : "owner", bank_account_id: pay.accounts[0]?.value ?? "", method: pay.methods[0]?.value ?? "" }} />}</PageHead>
      {link?.session && link.expense_from && <Alert className="mb-4">Coaching costs come in from MIY portal by themselves. Do not add those here too, or they are counted twice.</Alert>}
      {on.length ? <><p className="mb-3 text-sm">About <b className="num font-semibold">{rm(month.toFixed(2))}</b> a month on average.</p><ul className="divide-y overflow-hidden rounded-xl border bg-card">{on.map(row)}</ul></> : <Empty>No regular bills yet. Add rent, phone, insurance or anything that comes back.</Empty>}
      {off.length > 0 && <Section title="Stopped"><ul className="divide-y overflow-hidden rounded-xl border bg-card">{off.map(row)}</ul></Section>}
    </>
  );
}
