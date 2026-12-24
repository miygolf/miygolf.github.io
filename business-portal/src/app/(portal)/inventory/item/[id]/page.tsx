import Link from "next/link";
import { DataTable, Facts, PageHead, Section } from "@/components/data/table";
import { Files } from "@/components/data/files";
import { FormDialog } from "@/components/form/form-dialog";
import type { Field } from "@/components/form/fields";
import { Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, one, rows } from "@/lib/data";
import { day } from "@/lib/dates";
import { initialFrom } from "@/lib/forms";
import { CONDITION } from "@/lib/inventory";
import { qty, rm } from "@/lib/money";
export default async function Item({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireAccess("inventory.view"), { id } = await params, d = await db();
  const i = await one(d.from("inventory_items").select("*, products(id, product_name, sku), inventory_locations(location_name), suppliers(id, name)").eq("id", id).single());
  const [moves, costs] = await Promise.all([rows(d.from("inventory_movements").select("id, movement_type, quantity, total_cost, reason, movement_date").eq("inventory_item_id", id).order("movement_date").order("created_at")), can(a, "expenses.view") ? rows(d.from("expenses").select("id, expense_number, description, expense_date, amount").eq("inventory_item_id", id).eq("approval_status", "approved").order("expense_date")) : []]);
  const here = Number(i.quantity) > 0, f: Field[] = [{ name: "serial_number", label: "Serial number", half: true }, { name: "condition", label: "Condition", type: "select", options: CONDITION, required: true, half: true }, { name: "listing_price", label: "Asking price (RM)", type: "money", half: true }, ...(here ? [{ name: "status", label: "Status", type: "select", required: true, half: true, options: ["available", "reserved", "under_inspection", "under_repair", "returned"].map((x) => ({ value: x, label: words(x) })) } as Field] : []), { name: "seller_name", label: "Bought from" }, { name: "inspection_notes", label: "Inspection notes", type: "textarea" }];
  return (
    <>
      <PageHead title={i.products?.product_name} sub={<span className="flex flex-wrap items-center gap-2"><Status value={i.status} />{i.serial_number ? `S/N ${i.serial_number}` : "No serial number"}</span>} back={{ href: `/inventory/${i.product_id}`, label: "Product" }}>{can(a, "inventory.manage") && <FormDialog op="save_item" title="Edit this piece" button="Edit" fields={f} initial={initialFrom(i, f)} fixed={{ id, updated_at: i.updated_at }} />}</PageHead>
      <Facts items={[["Bought for", rm(i.acquisition_cost)], ["Repair and refurbishment", rm(i.repair_cost)], ["Other cost", Number(i.additional_cost) > 0 && rm(i.additional_cost)], ["Total cost", rm(Number(i.acquisition_cost) + Number(i.repair_cost) + Number(i.additional_cost))], ["Asking price", rm(i.listing_price)], ["Sold for", i.final_selling_price && rm(i.final_selling_price)], ["Gross profit", i.final_selling_price && i.status === "sold" && rm(Number(i.final_selling_price) - Number(i.acquisition_cost) - Number(i.repair_cost) - Number(i.additional_cost))], ["Condition", words(i.condition ?? "")], ["Location", here && i.inventory_locations?.location_name], ["Bought from", i.suppliers ? <Link key="s" className="text-primary hover:underline" href={`/suppliers/${i.suppliers.id}`}>{i.suppliers.name}</Link> : i.seller_name], ["In stock since", day(i.acquired_at)], ["Inspection notes", i.inspection_notes]]} />
      <Files type="item_photo" reference="inventory_item" id={id} canAdd={can(a, "inventory.manage")} title="Photos" />
      {costs.length > 0 && <Section title="Costs added"><DataTable label="Costs" rows={costs} id={(r) => r.id} href={(r) => `/expenses/${r.id}`} cols={[{ label: "Description", cell: (r) => r.description, on: "title" }, { label: "Date", cell: (r) => day(r.expense_date), on: "sub" }, { label: "Amount", cell: (r) => rm(r.amount), num: true, on: "value" }]} /></Section>}
      <Section title="History"><DataTable label="History" rows={moves} id={(r) => r.id} cols={[{ label: "Movement", cell: (r) => words(r.movement_type), on: "title" }, { label: "Date", cell: (r) => [day(r.movement_date), r.reason].filter(Boolean).join(", "), on: "sub" }, { label: "Cost", cell: (r) => rm(r.total_cost), num: true }, { label: "Quantity", cell: (r) => qty(r.quantity), num: true, on: "value" }]} /></Section>
    </>
  );
}
