import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, PageHead, Pager, Tabs } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { Button } from "@/components/ui/button";
import { Activity, Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { SIZE, activities, db, like, pageOf, paged, range, type Search } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Invoices" };
export default async function Invoices({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("sales.view", "coaching.view"), sp = await searchParams, page = pageOf(sp.page), q = like(sp.q), tab = ["receipts", "credit_notes"].includes(sp.tab ?? "") ? sp.tab! : "", d = await db(), acts = await activities();
  const byName = q && !/\d/.test(q), inner = byName ? "!inner" : "";
  let content;
  if (tab === "receipts") {
    let s = d.from("payments").select(`id, payment_number, payment_date, amount, unallocated_amount, method, reference, status, kind, activity_id, customers${inner}(name)`, { count: "exact" }).in("kind", ["customer_receipt", "customer_refund"]).order("payment_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
    if (q) s = byName ? s.ilike("customers.name", `%${q}%`) : s.or(`payment_number.ilike.%${q}%,reference.ilike.%${q}%`);
    const { rows, total } = await paged(s);
    content = <><DataTable label="Receipts" rows={rows} id={(r) => r.id} href={(r) => `/payments/${r.id}`} empty="No money received yet." cols={[{ label: "Number", cell: (r) => r.payment_number, on: "sub" }, { label: "Customer", cell: (r) => r.customers?.name ?? "", on: "title" }, { label: "Date", cell: (r) => day(r.payment_date) }, { label: "Method", cell: (r) => words(r.method) }, { label: "Activity", cell: (r) => <Activity code={acts.find((x) => x.id === r.activity_id)?.code} /> }, { label: "Status", cell: (r) => (r.status === "void" ? <Status value="void" /> : Number(r.unallocated_amount) > 0 ? `${rm(r.unallocated_amount)} deposit left` : r.kind === "customer_refund" ? "Refund" : "") }, { label: "Amount", cell: (r) => rm(r.kind === "customer_refund" ? -r.amount : r.amount), num: true, on: "value" }]} /><Pager page={page} size={SIZE} total={total} params={sp} base="/invoices" /></>;
  } else if (tab === "credit_notes") {
    let s = d.from("credit_notes").select(`id, credit_note_number, issue_date, total, unallocated_amount, reason, invoice_id, invoices(invoice_number), customers${inner}(name)`, { count: "exact" }).order("issue_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
    if (q) s = byName ? s.ilike("customers.name", `%${q}%`) : s.ilike("credit_note_number", `%${q}%`);
    const { rows, total } = await paged(s);
    content = <><DataTable label="Credit notes" rows={rows} id={(r) => r.id} href={(r) => `/invoices/${r.invoice_id}`} empty="No credit notes." cols={[{ label: "Number", cell: (r) => r.credit_note_number, on: "sub" }, { label: "Customer", cell: (r) => r.customers?.name, on: "title" }, { label: "Invoice", cell: (r) => r.invoices?.invoice_number }, { label: "Date", cell: (r) => day(r.issue_date) }, { label: "Reason", cell: (r) => r.reason }, { label: "Still to use", cell: (r) => (Number(r.unallocated_amount) > 0 ? `${rm(r.unallocated_amount)} still owed back` : "") }, { label: "Total", cell: (r) => rm(r.total), num: true, on: "value" }]} /><Pager page={page} size={SIZE} total={total} params={sp} base="/invoices" /></>;
  } else {
    let s = d.from("invoices").select(`id, invoice_number, kind, issue_date, due_date, total, balance, status, activity_id, customers${inner}(name)`, { count: "exact" }).order("issue_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
    if (sp.status === "overdue") s = s.gt("balance", 0).lt("due_date", today()); else if (sp.status === "open") s = s.gt("balance", 0); else if (sp.status) s = s.eq("status", sp.status);
    if (sp.activity) s = s.eq("activity_id", acts.find((x) => x.code === sp.activity)?.id ?? "00000000-0000-0000-0000-000000000000");
    if (q) s = byName ? s.ilike("customers.name", `%${q}%`) : s.ilike("invoice_number", `%${q}%`);
    const { rows, total } = await paged(s);
    content = <>
      <DataTable label="Invoices" rows={rows} id={(r) => r.id} href={(r) => `/invoices/${r.id}`} empty="No invoices found." cols={[{ label: "Number", cell: (r) => r.invoice_number, on: "sub" }, { label: "Customer", cell: (r) => r.customers?.name ?? "", on: "title" }, { label: "Date", cell: (r) => day(r.issue_date) }, { label: "Due", cell: (r) => day(r.due_date), on: "none" }, { label: "Activity", cell: (r) => <Activity code={acts.find((x) => x.id === r.activity_id)?.code} /> },
        { label: "Status", cell: (r) => <Status value={Number(r.balance) > 0 && r.due_date < today() ? "overdue" : r.status} /> }, { label: "Balance", cell: (r) => (Number(r.balance) > 0 ? <><span className="md:hidden">Owed </span>{rm(r.balance)}</> : <span className="max-md:hidden">-</span>), num: true }, { label: "Total", cell: (r) => rm(r.total), num: true, on: "value" }]} />
      <Pager page={page} size={SIZE} total={total} params={sp} base="/invoices" /></>;
  }
  return (
    <>
      <PageHead title="Invoices">{can(a, "sales.create", "coaching.manage") && <Button asChild><Link href="/invoices/new">Coaching invoice</Link></Button>}{can(a, "sales.create") && <Button asChild variant="outline"><Link href="/sales/new">Product sale</Link></Button>}</PageHead>
      <Tabs base="/invoices" current={tab} tabs={[["", "Invoices"], ["receipts", "Receipts"], ["credit_notes", "Credit notes"]]} />
      <Filters key={tab} search="Customer or number" selects={tab ? [] : [{ name: "status", label: "Status", all: "Every status", options: [["open", "Not fully paid"], ["overdue", "Overdue"], ["paid", "Paid"], ["credited", "Credited"], ["void", "Void"]] }, { name: "activity", label: "Activity", all: "Every activity", options: acts.filter((x) => !x.is_shared).map((x) => [x.code, x.name]) }]} />
      {content}
    </>
  );
}
