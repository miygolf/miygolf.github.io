import Link from "next/link";
import { DataTable, Facts, PageHead, Section } from "@/components/data/table";
import { FormDialog } from "@/components/form/form-dialog";
import { Activity, Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { activities, db, one, rows } from "@/lib/data";
import { dateTime, day } from "@/lib/dates";
import { rm } from "@/lib/money";
const LINKS: Record<string, string> = { invoice: "/invoices/", payment: "/payments/", expense: "/expenses/" };
const REVERSIBLE = ["manual", "owner_drawing", "owner_capital", "other_income", "transfer", "sst_payment", "bank_entry", "payment", "invoice", "expense", "allocation", "asset"];
export default async function Transaction({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireAccess("transactions.create", "accounting.view"), { id } = await params, d = await db();
  const e = await one(d.from("journal_entries").select("*").eq("id", id).single());
  const [lines, acts, who, other] = await Promise.all([rows(d.from("journal_entry_lines").select("id, line_no, debit, credit, description, business_activity_id, account_id").eq("journal_entry_id", id).order("line_no")), activities(), rows(d.from("profiles").select("id, full_name").in("id", [e.created_by, e.approved_by].filter(Boolean))), rows(d.from("journal_entries").select("id, journal_number").in("id", [e.reversal_of, e.reversed_by].filter(Boolean)))]);
  const accs = await rows(d.from("accounts").select("id, account_code, account_name").in("id", lines.map((l) => l.account_id)));
  const name = (x: string) => who.find((w) => w.id === x)?.full_name, acc = (x: string) => accs.find((y) => y.id === x), code = (x: string) => acts.find((y) => y.id === x)?.code;
  const link = (x: string | null) => { const o = other.find((y) => y.id === x); return o && <Link className="text-primary hover:underline" href={`/transactions/${o.id}`}>{o.journal_number}</Link>; };
  return (
    <>
      <PageHead title={e.description} sub={<span className="flex flex-wrap items-center gap-2"><Status value={e.status} />{e.journal_number}<Activity code={code(e.business_activity_id)} /></span>} back={{ href: "/transactions", label: "Transactions" }}>
        {e.status === "pending" && can(a, "journals.approve") && <><FormDialog op="decide_journal" title="Post this journal" button="Approve and post" submit="Post it" fixed={{ id, approve: true }} /><FormDialog op="decide_journal" title="Reject this journal" button="Reject" variant="outline" danger submit="Reject" fixed={{ id, approve: false }} /></>}
        {e.status === "posted" && !e.reversal_of && REVERSIBLE.includes(e.source_type) && can(a, "journals.reverse") && <FormDialog op="reverse_transaction" title="Reverse this transaction" button="Reverse" variant="outline" danger submit="Reverse it" description="The original is never changed or deleted. A second entry cancels it out, and the linked invoice, payment or stock is put back as well." fixed={{ journal_id: id }} fields={[{ name: "reason", label: "Reason", required: true }, { name: "date", label: "Date of the reversal", type: "date", hint: "Empty = today" }]} />}
      </PageHead>
      <Facts items={[["Date", day(e.transaction_date)], ["Amount", rm(e.total)], ["Type", e.reversal_of ? "Reversal" : words(e.source_type)], ["Reference", e.reference], ["Reverses", link(e.reversal_of)], ["Reversed by", link(e.reversed_by)], ["Reason", e.reversal_reason], ["Entered by", name(e.created_by)], ["Approved by", name(e.approved_by)], ["Posted", e.posted_at && dateTime(e.posted_at)], ["Source", LINKS[e.source_type] && !e.reversal_of && <Link key="s" className="text-primary hover:underline" href={`${LINKS[e.source_type]}${e.source_id}`}>Open the {words(e.source_type).toLowerCase()}</Link>]]} />
      <Section title="Accounting entry"><DataTable label="Lines" rows={lines} id={(r) => r.id} cols={[{ label: "Account", cell: (r) => `${acc(r.account_id)?.account_code ?? ""} ${acc(r.account_id)?.account_name ?? "Account"}`, on: "title" }, { label: "Description", cell: (r) => r.description, on: "sub" }, { label: "Activity", cell: (r) => <Activity code={code(r.business_activity_id)} /> }, { label: "Debit", cell: (r) => (Number(r.debit) > 0 ? <><span className="text-xs font-normal text-muted-foreground md:hidden">Debit </span>{rm(r.debit)}</> : ""), num: true, on: "value" }, { label: "Credit", cell: (r) => (Number(r.credit) > 0 ? <><span className="text-xs font-normal text-muted-foreground md:hidden">Credit </span>{rm(r.credit)}</> : ""), num: true, on: "value" }]} /></Section>
    </>
  );
}
