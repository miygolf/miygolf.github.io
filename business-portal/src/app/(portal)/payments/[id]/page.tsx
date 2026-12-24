import Link from "next/link";
import { DataTable, Facts, PageHead, Section } from "@/components/data/table";
import { FormDialog } from "@/components/form/form-dialog";
import { DocButtons } from "@/components/form/share";
import { Activity, Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { activities, db, one, payChoices, rows } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { moneyFields, moneyInitial } from "@/lib/forms";
import { rm } from "@/lib/money";
const KIND: Record<string, string> = { customer_receipt: "Payment received", customer_refund: "Refund to customer", supplier_payment: "Payment to supplier", supplier_refund: "Refund from supplier", expense_payment: "Expense payment" };
export default async function Payment({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireAccess(), { id } = await params, d = await db();
  const p = await one(d.from("payments").select("*, customers(id, name, phone), suppliers(id, name, phone)").eq("id", id).single());
  const [allocs, acts, pay] = await Promise.all([rows(d.from("payment_allocations").select("id, document_type, document_id, allocated_amount, allocated_on, voided_at").eq("payment_id", id).order("allocated_on")), activities(), payChoices(a)]);
  const ids = (t: string) => allocs.filter((x) => x.document_type === t).map((x) => x.document_id as string);
  const [inv, pur, exp] = await Promise.all([ids("invoice").length ? rows(d.from("invoices").select("id, invoice_number").in("id", ids("invoice"))) : [], ids("purchase").length ? rows(d.from("purchases").select("id, purchase_number").in("id", ids("purchase"))) : [], ids("expense").length ? rows(d.from("expenses").select("id, expense_number").in("id", ids("expense"))) : []]);
  const names: Record<string, [string, string]> = Object.fromEntries([...inv.map((x) => [x.id, [x.invoice_number, `/invoices/${x.id}`]]), ...pur.map((x) => [x.id, [x.purchase_number, `/purchases/${x.id}`]]), ...exp.map((x) => [x.id, [x.expense_number, `/expenses/${x.id}`]])]);
  const party = p.customers ?? p.suppliers, left = Number(p.unallocated_amount), receipt = p.kind === "customer_receipt";
  return (
    <>
      <PageHead title={p.payment_number} sub={<span className="flex flex-wrap items-center gap-2"><Status value={p.status} />{KIND[p.kind]}<Activity code={acts.find((x) => x.id === p.activity_id)?.code} /></span>} back={receipt || p.kind === "customer_refund" ? { href: "/invoices?tab=receipts", label: "Receipts" } : { href: "/purchases", label: "Purchases" }}>
        {p.status === "posted" && <DocButtons url={`/api/document/payment/${id}`} file={`${p.payment_number}.pdf`} text={`Receipt ${p.payment_number} from ${a.name}: ${rm(p.amount)}. Thank you!`} phone={party?.phone} />}
        {p.status === "posted" && left > 0 && can(a, "payments.refund") && <FormDialog op="record_refund" title="Give money back" button="Refund" variant="outline" description={`${rm(left)} of this payment is not used yet.`} fixed={{ source_type: "payment", source_id: id }} initial={moneyInitial(pay, today(), left.toFixed(2))} fields={moneyFields(pay, "Account")} />}
        {p.status === "posted" && can(a, "journals.reverse") && <FormDialog op="reverse_transaction" title="Void this payment" button="Void" variant="ghost" danger submit="Void it" description="For a bounced or mistyped payment. The bill opens again and the accounts get a reversing entry." fixed={{ journal_id: p.journal_entry_id }} fields={[{ name: "reason", label: "Reason", required: true }]} />}
      </PageHead>
      <Facts items={[["Amount", rm(p.amount)], ["Date", day(p.payment_date)], ["Method", words(p.method)], [p.customers ? "Customer" : "Supplier", party && (can(a, p.customers ? "customers.view" : "suppliers.view") ? <Link key="p" className="text-primary hover:underline" href={`/${p.customers ? "customers" : "suppliers"}/${party.id}`}>{party.name}</Link> : party.name)], ["Not used yet", left > 0 && rm(left)], ["Reference", p.reference], ["Notes", p.notes], ["Void reason", p.void_reason], ["Accounting entry", can(a, "accounting.view") && p.journal_entry_id && <Link key="j" className="text-primary hover:underline" href={`/transactions/${p.journal_entry_id}`}>Open</Link>]]} />
      <Section title="Used for"><DataTable label="Used for" rows={allocs} id={(r) => r.id} href={(r) => names[r.document_id]?.[1] ?? null} empty="Not used for a bill yet. It is kept as a deposit." cols={[{ label: "Document", cell: (r) => names[r.document_id]?.[0] ?? words(r.document_type), on: "title" }, { label: "Date", cell: (r) => day(r.allocated_on), on: "sub" }, { label: "Status", cell: (r) => (r.voided_at ? <Status value="void" /> : "") }, { label: "Amount", cell: (r) => rm(r.allocated_amount), num: true, on: "value" }]} /></Section>
    </>
  );
}
