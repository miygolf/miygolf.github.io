import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, PageHead, Pager } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { FormDialog } from "@/components/form/form-dialog";
import { Button } from "@/components/ui/button";
import { Activity, Status } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { Alert } from "@/components/ui/alert";
import { getLink } from "@/lib/coach/sync";
import { SIZE, activities, activityOptions, db, expenseCategories, isId, like, pageOf, paged, payChoices, products, range, suppliers, type Search } from "@/lib/data";
import { day, period, today } from "@/lib/dates";
import { expenseFields } from "@/lib/forms";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Expenses" };
export default async function Expenses({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("expenses.view", "expenses.create"), sp = await searchParams, page = pageOf(sp.page), q = like(sp.q);
  const [acts, categories, options, sup, pay, prod] = await Promise.all([activities(), expenseCategories(), activityOptions(), suppliers(), payChoices(a), can(a, "inventory.view") ? products() : []]);
  let s = (await db()).from("expenses").select("id, expense_number, expense_date, description, amount, balance, approval_status, payment_status, receipt_url, activity_id, expense_categories(name)", { count: "exact" }).order("expense_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
  if (sp.status === "unpaid") s = s.gt("balance", 0); else if (sp.status === "no_receipt") s = s.is("receipt_url", null).eq("approval_status", "approved"); else if (sp.status) s = s.eq("approval_status", sp.status);
  if (isId(sp.category)) s = s.eq("category_id", sp.category);
  if (sp.p) { const r = period(sp.p, sp.from, sp.to); s = s.gte("expense_date", r.from).lte("expense_date", r.to); }
  if (q) s = s.or(`description.ilike.%${q}%,expense_number.ilike.%${q}%,reference.ilike.%${q}%`);
  const { rows, total } = await paged(s), { link } = await getLink(a.businessId);
  const items = prod.flatMap((p) => p.classification === "new" ? [] : p.pieces.map((x) => ({ value: x.id, label: `${p.name} · ${x.label}` })));
  return (
    <>
      <PageHead title="Expenses">{can(a, "expenses.view") && <Button asChild variant="outline"><Link href="/expenses/regular">Regular bills</Link></Button>}{can(a, "expenses.create") && <FormDialog op="create_expense" title="Add an expense" button="Add expense" openOn="expense" draft="expense" fields={expenseFields({ categories, activities: options, suppliers: sup, items, pay })} initial={{ date: today(), pay: pay.accounts.length ? "bank" : "owner", bank_account_id: pay.accounts[0]?.value ?? "", method: pay.methods[0]?.value ?? "" }} />}</PageHead>
      {link?.session && link.expense_from && <Alert className="mb-4">Coaching expenses come in from MIY portal by themselves. Enter those there, and only the others here.</Alert>}
      <Filters search="Description or number" period={sp.p ?? "all"} from={sp.from} to={sp.to} selects={[{ name: "status", label: "Status", all: "Every status", options: [["pending", "Waiting for approval"], ["approved", "Approved"], ["unpaid", "Not paid yet"], ["no_receipt", "Receipt missing"], ["rejected", "Rejected"], ["void", "Void"]] }, { name: "category", label: "Category", all: "Every category", options: categories.map((c) => [c.value, c.label]) }]} />
      <DataTable label="Expenses" rows={rows} id={(r) => r.id} href={(r) => `/expenses/${r.id}`} empty="No expenses found." cols={[{ label: "Number", cell: (r) => r.expense_number, on: "none" }, { label: "Description", cell: (r) => r.description, on: "title" }, { label: "Category", cell: (r) => r.expense_categories?.name, on: "sub" }, { label: "Date", cell: (r) => day(r.expense_date) }, { label: "Activity", cell: (r) => <Activity code={acts.find((x) => x.id === r.activity_id)?.code} /> }, { label: "Status", cell: (r) => <Status value={r.approval_status === "approved" ? r.payment_status : r.approval_status} /> }, { label: "Receipt", cell: (r) => (r.receipt_url ? "Receipt" : "No receipt"), wide: true }, { label: "Amount", cell: (r) => rm(r.amount), num: true, on: "value" }]} />
      <Pager page={page} size={SIZE} total={total} params={sp} base="/expenses" />
    </>
  );
}
