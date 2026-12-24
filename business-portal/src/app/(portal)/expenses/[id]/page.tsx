import Link from "next/link";
import { Facts, PageHead, Section } from "@/components/data/table";
import { FileGrid } from "@/components/data/files";
import { FormDialog } from "@/components/form/form-dialog";
import { DocButtons } from "@/components/form/share";
import { Activity, Status } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { activities, db, fileLinks, one, payChoices } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { moneyFields, moneyInitial } from "@/lib/forms";
import { rm } from "@/lib/money";
export default async function Expense({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireAccess("expenses.view", "expenses.create"), { id } = await params, d = await db();
  const e = await one(d.from("expenses").select("*, expense_categories(name), suppliers(id, name)").eq("id", id).single());
  const [acts, pay, links] = await Promise.all([activities(), payChoices(a), fileLinks([e.receipt_url])]), owed = Number(e.balance);
  return (
    <>
      <PageHead title={e.description} sub={<span className="flex flex-wrap items-center gap-2"><Status value={e.approval_status === "approved" ? e.payment_status : e.approval_status} />{e.expense_number}<Activity code={acts.find((x) => x.id === e.activity_id)?.code} /></span>} back={{ href: "/expenses", label: "Expenses" }}>
        {e.approval_status === "pending" && can(a, "expenses.approve") && <><FormDialog op="decide_expense" title="Approve this expense" button="Approve" submit="Approve" description={`${rm(e.amount)} will be posted to the accounts.`} fixed={{ id, approve: true }} /><FormDialog op="decide_expense" title="Reject this expense" button="Reject" variant="outline" danger submit="Reject" fixed={{ id, approve: false }} fields={[{ name: "reason", label: "Reason", required: true }]} /></>}
        {owed > 0 && can(a, "payments.record") && <FormDialog op="pay_supplier" title="Pay this bill" button="Pay" description={`${rm(owed)} is owed.`} fixed={{ supplier_id: e.supplier_id ?? "", activity_id: acts.find((x) => x.id === e.activity_id)?.code }} invoice={{ id, owed: owed.toFixed(2), type: "expense" }} initial={moneyInitial(pay, today(), owed.toFixed(2))} fields={moneyFields(pay, "From account")} />}
        <DocButtons url={`/api/document/expense/${id}`} file={`${e.expense_number}.pdf`} text={`Expense voucher ${e.expense_number}`} />
        {e.approval_status === "approved" && can(a, "journals.reverse") && <FormDialog op="reverse_transaction" title="Void this expense" button="Void" variant="ghost" danger submit="Void it" description="The record stays on file and the accounts get a reversing entry." fixed={{ journal_id: e.journal_entry_id }} fields={[{ name: "reason", label: "Reason", required: true }]} />}
      </PageHead>
      <Facts items={[["Amount", rm(e.amount)], ["Of which tax", Number(e.tax_amount) > 0 && rm(e.tax_amount)], ["Date", day(e.expense_date)], ["Category", e.expense_categories?.name], ["Supplier", e.suppliers?.name], ["Paid by", e.paid_by_owner ? "Owner's own money" : e.payment_method ? "Business account" : ""], ["Payment due", owed > 0 && day(e.due_date)], ["Receipt no.", e.reference], ["Added to the cost of a stock item", e.capitalised && "Yes"], ["Reason", e.rejection_reason], ["Notes", e.notes], ["Accounting entry", can(a, "accounting.view") && e.journal_entry_id && <Link key="j" className="text-primary hover:underline" href={`/transactions/${e.journal_entry_id}`}>Open</Link>]]} />
      <Section title="Receipt">{e.receipt_url ? <FileGrid files={[{ id: "r", url: links[e.receipt_url] ?? "", name: "Receipt", pdf: String(e.receipt_url).endsWith(".pdf") }]} /> : <p className="text-sm text-muted-foreground">No receipt was attached.</p>}</Section>
    </>
  );
}
