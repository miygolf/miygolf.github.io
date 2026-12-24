import Link from "next/link";
import { DataTable, Facts, PageHead, Section } from "@/components/data/table";
import { FormDialog } from "@/components/form/form-dialog";
import { DocButtons } from "@/components/form/share";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, one, payChoices, rows } from "@/lib/data";
import { day } from "@/lib/dates";
import { qty, rm } from "@/lib/money";
export default async function Sale({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireAccess("sales.view"), { id } = await params, d = await db();
  const s = await one(d.from("sales").select("*, customers(id, name, phone)").eq("id", id).single());
  const [items, pay] = await Promise.all([rows(d.from("sale_items").select("*, products(product_name, sku), inventory_items(serial_number)").eq("sale_id", id).order("line_no")), payChoices(a)]);
  const open = ["quotation", "order"].includes(s.status), edit = can(a, "sales.create");
  return (
    <>
      <PageHead title={s.sale_number} sub={<span className="flex items-center gap-2"><Status value={s.status} />{s.customers?.name ?? "Walk-in customer"}</span>} back={{ href: "/sales", label: "Sales" }}>
        {s.invoice_id && <Button asChild><Link href={`/invoices/${s.invoice_id}`}>Open invoice {s.invoice_number}</Link></Button>}
        {edit && open && <FormDialog op="update_sale" title="Invoice this sale" button="Make invoice" submit="Create invoice" description="Stock goes out and the sale is posted to the accounts." fixed={{ sale_id: id, action: "invoice" }} fields={[{ name: "date", label: "Invoice date", type: "date", hint: "Empty = today", half: true }, { name: "due_date", label: "Payment due", type: "date", half: true }]} pay={can(a, "payments.record") ? pay : undefined} payTotal={Number(s.total).toFixed(2)} go={`/sales/${id}`} />}
        {edit && s.status === "quotation" && <FormDialog op="update_sale" title="Turn into an order" button="Make order" variant="outline" submit="Make order" description="Preloved pieces on it are reserved for this customer. Nothing is posted to the accounts yet." fixed={{ sale_id: id, action: "order" }} />}
        {open && <DocButtons url={`/api/document/sale/${id}`} file={`${s.sale_number}.pdf`} text={`${s.sale_number}: ${rm(s.total)}`} phone={s.customers?.phone} />}
        {edit && open && <FormDialog op="update_sale" title="Cancel this sale" button="Cancel" variant="ghost" danger submit="Cancel it" description="Reserved pieces become available again. The record stays in the list as cancelled." fixed={{ sale_id: id, action: "cancel" }} />}
      </PageHead>
      <Facts items={[["Date", day(s.sale_date)], ["Valid until", s.valid_until && day(s.valid_until)], ["Discount", Number(s.discount) > 0 && rm(s.discount)], ["SST", Number(s.tax_amount) > 0 && rm(s.tax_amount)], ["Total", rm(s.total)], ["Notes", s.notes]]} />
      <Section title="Items"><DataTable label="Items" rows={items} id={(r) => r.id} cols={[{ label: "Item", cell: (r) => r.description, on: "title" }, { label: "SKU", cell: (r) => r.products?.sku ?? "", on: "sub" }, { label: "Quantity", cell: (r) => `${qty(r.quantity)} x ${rm(r.unit_price)}`, num: true }, { label: "Discount", cell: (r) => (Number(r.discount) > 0 ? `Discount ${rm(r.discount)}` : ""), num: true }, { label: "Total", cell: (r) => rm(r.total), num: true, on: "value" }]} /></Section>
    </>
  );
}
