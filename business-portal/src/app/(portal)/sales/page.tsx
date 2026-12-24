import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, PageHead, Pager } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { Button } from "@/components/ui/button";
import { Activity, Status } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { SIZE, activities, db, like, pageOf, paged, range, type Search } from "@/lib/data";
import { day } from "@/lib/dates";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Sales" };
export default async function Sales({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("sales.view"), sp = await searchParams, page = pageOf(sp.page), q = like(sp.q), acts = await activities();
  let s = (await db()).from("sales").select(`id, sale_number, invoice_number, sale_date, total, status, activity_id, customers${q && !/\d/.test(q) ? "!inner" : ""}(name)`, { count: "exact" }).order("sale_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
  if (sp.status) s = s.eq("status", sp.status);
  if (q) s = /\d/.test(q) ? s.or(`sale_number.ilike.%${q}%,invoice_number.ilike.%${q}%`) : s.ilike("customers.name", `%${q}%`);
  const { rows, total } = await paged(s);
  return (
    <>
      <PageHead title="Sales" sub="Quotations, orders and sales">{can(a, "sales.create") && <Button asChild><Link href="/sales/new">New sale</Link></Button>}</PageHead>
      <Filters search="Customer or number" selects={[{ name: "status", label: "Status", all: "Every status", options: [["quotation", "Quotations"], ["order", "Orders"], ["invoiced", "Invoiced"], ["cancelled", "Cancelled"], ["void", "Void"]] }]} />
      <DataTable label="Sales" rows={rows} id={(r) => r.id} href={(r) => `/sales/${r.id}`} empty="No sales yet." cols={[
        { label: "Number", cell: (r) => r.sale_number, on: "sub" }, { label: "Customer", cell: (r) => r.customers?.name ?? "Walk-in customer", on: "title" }, { label: "Date", cell: (r) => day(r.sale_date) },
        { label: "Activity", cell: (r) => <Activity code={acts.find((x) => x.id === r.activity_id)?.code} /> }, { label: "Invoice", cell: (r) => r.invoice_number ?? "", wide: true, on: "none" }, { label: "Status", cell: (r) => <Status value={r.status} /> }, { label: "Total", cell: (r) => rm(r.total), num: true, on: "value" }]} />
      <Pager page={page} size={SIZE} total={total} params={sp} base="/sales" />
    </>
  );
}
