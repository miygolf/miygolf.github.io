import type { Metadata } from "next";
import { DataTable, PageHead, Pager } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { FormDialog } from "@/components/form/form-dialog";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { SIZE, db, like, pageOf, paged, range, rows as list, type Search } from "@/lib/data";
import { contactFields } from "@/lib/forms";
import { rm } from "@/lib/money";
export const metadata: Metadata = { title: "Customers" };
export default async function Customers({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("customers.view"), sp = await searchParams, page = pageOf(sp.page), q = like(sp.q), d = await db();
  let s = d.from("customers").select("id, name, phone, email, is_active, is_walk_in", { count: "exact" }).order("name").range(...range(page));
  s = sp.status === "inactive" ? s.eq("is_active", false) : s.eq("is_active", true);
  if (q) s = s.or(`name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%`);
  const { rows, total } = await paged(s);
  const owed = await list(d.from("invoices").select("customer_id, balance").in("customer_id", rows.map((r) => r.id)).gt("balance", 0));
  const bal = (id: string) => owed.filter((o) => o.customer_id === id).reduce((t, o) => t + Number(o.balance), 0);
  return (
    <>
      <PageHead title="Customers" sub="One list for students and equipment buyers">{can(a, "customers.manage") && <FormDialog op="save_customer" title="New customer" button="Add customer" openOn="customer" fields={contactFields()} initial={{ is_active: true }} go="/customers/{id}" />}</PageHead>
      <Filters search="Name, phone or email" selects={[{ name: "status", label: "Status", all: "Active", options: [["inactive", "Not active"]] }]} />
      <DataTable label="Customers" rows={rows} id={(r) => r.id} href={(r) => `/customers/${r.id}`} empty="No customers found." cols={[{ label: "Name", cell: (r) => r.name, on: "title" }, { label: "Phone", cell: (r) => r.phone ?? (r.is_walk_in ? "For counter sales without a name" : ""), on: "sub" }, { label: "Email", cell: (r) => r.email ?? "" }, { label: "Owes", cell: (r) => { const b = bal(r.id); return b > 0 ? <>{rm(b)}<span className="block text-xs font-normal text-muted-foreground md:hidden">owed</span></> : ""; }, num: true, on: "value" }]} />
      <Pager page={page} size={SIZE} total={total} params={sp} base="/customers" />
    </>
  );
}
