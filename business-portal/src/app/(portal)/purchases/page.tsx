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
export const metadata: Metadata = { title: "Purchases" };
export default async function Purchases({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("purchases.view"), sp = await searchParams, page = pageOf(sp.page), q = like(sp.q), acts = await activities(), byName = q && !/\d/.test(q);
  let s = (await db()).from("purchases").select(`id, purchase_number, supplier_invoice_number, purchase_date, due_date, total, balance, status, activity_id, suppliers${byName ? "!inner" : ""}(name)`, { count: "exact" }).order("purchase_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
  if (sp.status === "unpaid") s = s.gt("balance", 0); else if (sp.status) s = s.eq("status", sp.status);
  if (q) s = byName ? s.ilike("suppliers.name", `%${q}%`) : s.or(`purchase_number.ilike.%${q}%,supplier_invoice_number.ilike.%${q}%`);
  const { rows, total } = await paged(s);
  return (
    <>
      <PageHead title="Purchases" sub="Orders to suppliers and stock received">{can(a, "purchases.create") && <Button asChild><Link href="/purchases/new">New purchase</Link></Button>}</PageHead>
      <Filters search="Supplier or number" selects={[{ name: "status", label: "Status", all: "Every status", options: [["unpaid", "Not fully paid"], ["ordered", "Ordered"], ["part_received", "Part received"], ["received", "Received"], ["cancelled", "Cancelled"]] }]} />
      <DataTable label="Purchases" rows={rows} id={(r) => r.id} href={(r) => `/purchases/${r.id}`} empty="No purchases yet." cols={[{ label: "Number", cell: (r) => r.purchase_number, on: "sub" }, { label: "Supplier", cell: (r) => r.suppliers?.name, on: "title" }, { label: "Date", cell: (r) => day(r.purchase_date) }, { label: "Activity", cell: (r) => <Activity code={acts.find((x) => x.id === r.activity_id)?.code} /> }, { label: "Status", cell: (r) => <Status value={r.status} /> }, { label: "Owed", cell: (r) => (Number(r.balance) > 0 ? <><span className="md:hidden">Owed </span>{rm(r.balance)}</> : <span className="max-md:hidden">-</span>), num: true }, { label: "Total", cell: (r) => rm(r.total), num: true, on: "value" }]} />
      <Pager page={page} size={SIZE} total={total} params={sp} base="/purchases" />
    </>
  );
}
