import type { Metadata } from "next";
import { DataTable, PageHead, Pager } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { FormDialog } from "@/components/form/form-dialog";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { SIZE, db, like, pageOf, paged, range, rows as list, type Search } from "@/lib/data";
import { contactFields } from "@/lib/forms";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Suppliers" };
export default async function Suppliers({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("suppliers.view"), sp = await searchParams, page = pageOf(sp.page), q = like(sp.q), d = await db();
  let s = d.from("suppliers").select("id, name, phone, supplier_type, products_supplied", { count: "exact" }).order("name").range(...range(page));
  s = sp.status === "inactive" ? s.eq("is_active", false) : s.eq("is_active", true);
  if (q) s = s.or(`name.ilike.%${q}%,phone.ilike.%${q}%,products_supplied.ilike.%${q}%`);
  const { rows, total } = await paged(s), ids = rows.map((r) => r.id);
  const [p, e] = await Promise.all([can(a, "purchases.view") ? list(d.from("purchases").select("supplier_id, balance").in("supplier_id", ids).gt("balance", 0)) : [], can(a, "expenses.view") ? list(d.from("expenses").select("supplier_id, balance").in("supplier_id", ids).gt("balance", 0)) : []]);
  const bal = (id: string) => [...p, ...e].filter((o) => o.supplier_id === id).reduce((t, o) => t + Number(o.balance), 0);
  return (
    <>
      <PageHead title="Suppliers" sub="Companies and people you buy from">{can(a, "suppliers.manage") && <FormDialog op="save_supplier" title="New supplier" button="Add supplier" openOn="supplier" fields={contactFields(true)} initial={{ is_active: true, supplier_type: "company" }} go="/suppliers/{id}" />}</PageHead>
      <Filters search="Name, phone or product" selects={[{ name: "status", label: "Status", all: "Active", options: [["inactive", "Not active"]] }]} />
      <DataTable label="Suppliers" rows={rows} id={(r) => r.id} href={(r) => `/suppliers/${r.id}`} empty="No suppliers found." cols={[{ label: "Name", cell: (r) => r.name, on: "title" }, { label: "Phone", cell: (r) => r.phone ?? "", on: "sub" }, { label: "Type", cell: (r) => (r.supplier_type === "individual" ? "Individual seller" : "Company") }, { label: "Supplies", cell: (r) => r.products_supplied ?? "", wide: true }, { label: "You owe", cell: (r) => { const b = bal(r.id); return b > 0 ? <>{rm(b)}<span className="block text-xs font-normal text-muted-foreground md:hidden">you owe</span></> : ""; }, num: true, on: "value" }]} />
      <Pager page={page} size={SIZE} total={total} params={sp} base="/suppliers" />
    </>
  );
}
