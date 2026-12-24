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
import { qty, rm } from "@/lib/money";
export default async function Customer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const a = await requireAccess("customers.view"), { id } = await params, sp = await searchParams, d = await db();
  const c = await one(d.from("customers").select("*").eq("id", id).single());
  const [inv, student, sales, credit, notes, pay] = await Promise.all([
    rows(d.from("invoices").select("id, invoice_number, issue_date, due_date, total, balance, amount_credited, status, kind").eq("customer_id", id).order("issue_date", { ascending: false }).limit(500)),
    can(a, "coaching.view") ? rows(d.from("students").select("id").eq("customer_id", id)) : [],
    can(a, "sales.view") ? rows(d.from("sales").select("id, sale_number, sale_date, status, sale_items(description, quantity, total)").eq("customer_id", id).order("sale_date", { ascending: false }).limit(50)) : [],
    rows(d.from("payments").select("id, payment_number, unallocated_amount").eq("customer_id", id).eq("status", "posted").gt("unallocated_amount", 0)),
    rows(d.from("credit_notes").select("id, unallocated_amount").eq("customer_id", id).gt("unallocated_amount", 0)), payChoices(a),
  ]);
  const live = inv.filter((x) => x.status !== "void"), sum = (r: { [k: string]: unknown }[], k: string) => r.reduce((t, x) => t + Number(x[k] ?? 0), 0);
  const left = sum(credit, "unallocated_amount") + sum(notes, "unallocated_amount"), f = contactFields();
  return (
    <>
      <PageHead title={c.name} sub={[c.phone, c.email].filter(Boolean).join(" · ") || (c.is_walk_in ? "Used for counter sales without a name" : "No contact details")} back={{ href: "/customers", label: "Customers" }}>
        {can(a, "sales.create") && <Button asChild><Link href={`/sales/new?customer=${id}`}>New sale</Link></Button>}
        {can(a, "payments.record") && !c.is_walk_in && <FormDialog op="receive_payment" title="Deposit received" button="Deposit" variant="outline" description="Money before there is an invoice. It is a liability until you use it. For an unpaid invoice, open that invoice instead." fixed={{ customer_id: id }} fields={[{ name: "activity_id", label: "For", type: "select", required: true, options: [{ value: "COACH", label: "Coaching" }, { value: "NEW", label: "New equipment" }, { value: "PRE", label: "Preloved equipment" }] }, ...moneyFields(pay, "Into account")]} initial={{ ...moneyInitial(pay, today()), activity_id: "COACH" }} />}
        {can(a, "customers.manage") && !c.is_walk_in && <FormDialog op="save_customer" title="Edit customer" button="Edit" variant="outline" fields={f} initial={initialFrom(c, f)} fixed={{ id, updated_at: c.updated_at }} />}
        {student[0] ? <Button asChild variant="outline"><Link href={`/coaching/students/${student[0].id}`}>Student page</Link></Button> : can(a, "coaching.record") && !c.is_walk_in && <FormDialog op="save_student" title="Make this customer a student" button="Add as student" variant="outline" submit="Add" fixed={{ customer_id: id, is_active: true }} fields={[{ name: "registration_date", label: "Registration date", type: "date" }]} initial={{ registration_date: today() }} go="/coaching/students/{id}" />}
      </PageHead>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Total spent" value={rm(sum(live, "total") - sum(live, "amount_credited"))} /><Stat label="Owes now" value={rm(sum(live, "balance"))} tone={live.some((x) => Number(x.balance) > 0 && x.due_date < today()) ? "bad" : undefined} /><Stat label="Deposits and credit" value={rm(left)} /><Stat label="Invoices" value={live.length} /></div>
      {(c.address || c.tax_identification || c.id_number || c.notes) && <div className="mt-5"><Facts items={[["Address", [c.address, c.postcode, c.city, c.state].filter(Boolean).join(", ")], ["Tax number", c.tax_identification], [c.id_type ?? "ID", c.id_number], ["Notes", c.notes]]} /></div>}
      <Section title="Invoices"><DataTable label="Invoices" rows={inv.slice(0, 20)} id={(r) => r.id} href={(r) => `/invoices/${r.id}`} empty="No invoices yet." cols={[{ label: "Number", cell: (r) => r.invoice_number, on: "title" }, { label: "Date", cell: (r) => day(r.issue_date), on: "sub" }, { label: "Status", cell: (r) => <Status value={Number(r.balance) > 0 && r.due_date < today() ? "overdue" : r.status} /> }, { label: "Owes", cell: (r) => (Number(r.balance) > 0 ? <><span className="md:hidden">Owes </span>{rm(r.balance)}</> : ""), num: true }, { label: "Total", cell: (r) => rm(r.total), num: true, on: "value" }]} /></Section>
      {sales.length > 0 && <Section title="Equipment bought"><DataTable label="Equipment" rows={sales.filter((x) => x.status === "invoiced").flatMap((x) => x.sale_items.map((i: { description: string; quantity: string; total: string }, n: number) => ({ ...i, k: `${x.id}${n}`, sale: x })))} id={(r) => r.k} href={(r) => `/sales/${r.sale.id}`} cols={[{ label: "Item", cell: (r) => r.description, on: "title" }, { label: "Date", cell: (r) => `${day(r.sale.sale_date)} · ${r.sale.sale_number}`, on: "sub" }, { label: "Quantity", cell: (r) => `Qty ${qty(r.quantity)}`, num: true }, { label: "Total", cell: (r) => rm(r.total), num: true, on: "value" }]} /></Section>}
      <Statement business={a.businessId} kind="customer" party={c} sp={sp} name={a.name} />
    </>
  );
}
