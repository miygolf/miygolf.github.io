import Link from "next/link";
import { DataTable, Facts, PageHead, Section, Stat } from "@/components/data/table";
import { Statement } from "@/components/data/statement";
import { FormDialog } from "@/components/form/form-dialog";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, one, payChoices, rows, type Search } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { contactFields, initialFrom, moneyFields, moneyInitial } from "@/lib/forms";
import { rm } from "@/lib/money";
export default async function Supplier({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const a = await requireAccess("suppliers.view"), { id } = await params, sp = await searchParams, d = await db();
  const s = await one(d.from("suppliers").select("*").eq("id", id).single());
  const [pur, exp, adv, ret, pay] = await Promise.all([can(a, "purchases.view") ? rows(d.from("purchases").select("id, purchase_number, purchase_date, received_total, total, balance, status").eq("supplier_id", id).order("purchase_date", { ascending: false }).limit(500)) : [], can(a, "expenses.view") ? rows(d.from("expenses").select("id, expense_number, description, expense_date, amount, balance").eq("supplier_id", id).neq("approval_status", "void").order("expense_date", { ascending: false }).limit(200)) : [], can(a, "purchases.view") ? rows(d.from("payments").select("id, unallocated_amount").eq("supplier_id", id).eq("status", "posted").gt("unallocated_amount", 0)) : [], can(a, "purchases.view") ? rows(d.from("purchase_returns").select("id, unallocated_amount").eq("supplier_id", id).gt("unallocated_amount", 0)) : [], payChoices(a)]);
  const sum = (r: { [k: string]: unknown }[], k: string) => r.reduce((t, x) => t + Number(x[k] ?? 0), 0), f = contactFields(true);
  return (
    <>
      <PageHead title={s.name} sub={[s.contact_name, s.phone, s.email].filter(Boolean).join(" · ")} back={{ href: "/suppliers", label: "Suppliers" }}>
        {can(a, "purchases.create") && <Button asChild><Link href={`/purchases/new?supplier=${id}`}>New purchase</Link></Button>}
        {can(a, "payments.record") && <FormDialog op="pay_supplier" title="Deposit to this supplier" button="Pay deposit" variant="outline" description="Money before a bill. For a bill, open the purchase instead." fixed={{ supplier_id: id }} fields={[{ name: "activity_id", label: "For", type: "select", required: true, options: [{ value: "NEW", label: "New equipment" }, { value: "PRE", label: "Preloved equipment" }, { value: "COACH", label: "Coaching" }, { value: "GEN", label: "Shared" }] }, ...moneyFields(pay, "From account")]} initial={{ ...moneyInitial(pay, today()), activity_id: "NEW" }} />}
        {can(a, "suppliers.manage") && <FormDialog op="save_supplier" title="Edit supplier" button="Edit" variant="outline" fields={f} initial={initialFrom(s, f)} fixed={{ id, updated_at: s.updated_at }} />}
      </PageHead>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Bought in total" value={rm(sum(pur, "received_total") + sum(exp, "amount"))} /><Stat label="You owe now" value={rm(sum(pur, "balance") + sum(exp, "balance"))} /><Stat label="Deposits and credit" value={rm(sum(adv, "unallocated_amount") + sum(ret, "unallocated_amount"))} /><Stat label="Type" value={s.supplier_type === "individual" ? "Individual" : "Company"} /></div>
      {(s.address || s.products_supplied || s.tax_identification || s.notes) && <div className="mt-5"><Facts items={[["Supplies", s.products_supplied], ["Address", [s.address, s.postcode, s.city, s.state].filter(Boolean).join(", ")], ["Tax number", s.tax_identification], [s.id_type ?? "ID", s.id_number], ["Notes", s.notes]]} /></div>}
      {pur.length > 0 && <Section title="Purchases"><DataTable label="Purchases" rows={pur.slice(0, 20)} id={(r) => r.id} href={(r) => `/purchases/${r.id}`} cols={[{ label: "Number", cell: (r) => r.purchase_number, on: "title" }, { label: "Date", cell: (r) => day(r.purchase_date), on: "sub" }, { label: "Status", cell: (r) => <Status value={r.status} /> }, { label: "Owed", cell: (r) => (Number(r.balance) > 0 ? <><span className="md:hidden">Owed </span>{rm(r.balance)}</> : ""), num: true }, { label: "Total", cell: (r) => rm(r.total), num: true, on: "value" }]} /></Section>}
      {exp.length > 0 && <Section title="Expenses"><DataTable label="Expenses" rows={exp.slice(0, 20)} id={(r) => r.id} href={(r) => `/expenses/${r.id}`} cols={[{ label: "Description", cell: (r) => r.description, on: "title" }, { label: "Date", cell: (r) => day(r.expense_date), on: "sub" }, { label: "Owed", cell: (r) => (Number(r.balance) > 0 ? <><span className="md:hidden">Owed </span>{rm(r.balance)}</> : ""), num: true }, { label: "Amount", cell: (r) => rm(r.amount), num: true, on: "value" }]} /></Section>}
      {can(a, "purchases.view") && <Statement business={a.businessId} kind="supplier" party={s} sp={sp} name={a.name} />}
    </>
  );
}
