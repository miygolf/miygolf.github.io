import Link from "next/link";
import { DataTable, Facts, PageHead, Section, Stat } from "@/components/data/table";
import { Files } from "@/components/data/files";
import { FormDialog } from "@/components/form/form-dialog";
import type { Field } from "@/components/form/fields";
import { Button } from "@/components/ui/button";
import { Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, isId, one, rows, suppliers } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { initialFrom } from "@/lib/forms";
import { CONDITION, productFields } from "@/lib/inventory";
import { qty, rm } from "@/lib/money";
import { notFound } from "next/navigation";
export default async function Product({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireAccess("inventory.view"), { id } = await params, d = await db(); if (!isId(id)) notFound();
  const p = await one(d.from("products").select("*, product_categories(name), suppliers(id, name)").eq("id", id).single());
  const [items, moves, cats, loc, sup] = await Promise.all([rows(d.from("inventory_items").select("*, inventory_locations(location_name)").eq("product_id", id).order("acquired_at", { ascending: false }).limit(500)), rows(d.from("inventory_movements").select("id, movement_type, quantity, total_cost, reason, movement_date").eq("product_id", id).order("movement_date", { ascending: false }).order("created_at", { ascending: false }).limit(60)), rows(d.from("product_categories").select("id, name").eq("is_active", true).order("sort")), rows(d.from("inventory_locations").select("id, location_name, is_default").eq("is_active", true).order("is_default", { ascending: false })), can(a, "inventory.manage") ? suppliers() : []]);
  const live = items.filter((i) => Number(i.quantity) > 0), n = live.reduce((t, i) => t + Number(i.quantity), 0), value = live.reduce((t, i) => t + Number(i.total_cost), 0);
  const places = loc.map((l) => ({ value: l.id as string, label: l.location_name as string })), ind = p.track_individually, f = productFields({ categories: cats.map((c) => ({ value: c.id, label: c.name })), suppliers: sup });
  const pieces = live.map((i) => ({ value: i.id as string, label: `${i.serial_number ? `S/N ${i.serial_number}` : "No serial"} · ${words(i.condition ?? "")} · ${i.inventory_locations?.location_name ?? ""}` }));
  const adj: Field[] = [
    { name: "kind", label: "What happened?", type: "select", required: true, options: [{ value: "opening", label: "Stock I had before using this portal" }, { value: "in", label: "Found extra stock" }, { value: "out", label: "Missing or used up" }, { value: "write_off", label: "Damaged: write it off" }] },
    ...(ind ? [{ name: "item_id", label: "Which piece?", type: "select", options: pieces, required: true, when: ["kind", "out", "write_off"] } as Field] : [{ name: "quantity", label: "Quantity", type: "qty", required: true, half: true } as Field]),
    { name: "unit_cost", label: "Cost each (RM)", type: "money", required: true, when: ["kind", "opening", "in"], half: true }, { name: "date", label: "Date", type: "date", required: true, half: true }, { name: "location_id", label: "Location", type: "select", options: places, required: true, half: true },
    ...(ind ? [{ name: "serial_number", label: "Serial number", half: true, when: ["kind", "opening", "in"] }, { name: "condition", label: "Condition", type: "select", options: CONDITION, half: true, when: ["kind", "opening", "in"], required: true }, { name: "listing_price", label: "Asking price (RM)", type: "money", half: true, when: ["kind", "opening", "in"] }] as Field[] : []),
    { name: "reason", label: "Reason", hint: "Needed for everything except opening stock" },
  ];
  return (
    <>
      <PageHead title={p.product_name} sub={<span className="flex flex-wrap items-center gap-2">{words(p.classification)}, {p.sku}{!p.is_active && <Status value="inactive" />}</span>} back={{ href: "/inventory", label: "Inventory" }}>
        {can(a, "sales.create") && n > 0 && <Button asChild><Link href="/sales/new">Sell</Link></Button>}
        {can(a, "inventory.adjust") && <FormDialog op="adjust_stock" title="Correct the stock" button="Adjust stock" variant="outline" description="Bought something? Use a purchase instead, so the supplier and payment are recorded too." fields={adj} initial={{ kind: "opening", date: today(), location_id: places[0]?.value ?? "", condition: "good", listing_price: Number(p.selling_price).toFixed(2) }} fixed={{ product_id: id, ...(ind ? { quantity: "1" } : {}) }} />}
        {can(a, "inventory.adjust") && n > 0 && places.length > 1 && <FormDialog op="transfer_stock" title="Move stock" button="Move" variant="outline" submit="Move" fixed={{ product_id: id, ...(ind ? { quantity: "1" } : {}) }} initial={{ from_location_id: live[0]?.location_id ?? "", date: today() }} fields={[...(ind ? [{ name: "item_id", label: "Which piece?", type: "select", options: pieces, required: true } as Field] : [{ name: "quantity", label: "Quantity", type: "qty", required: true } as Field]), { name: "from_location_id", label: "From", type: "select", options: places, required: true, half: true }, { name: "to_location_id", label: "To", type: "select", options: places, required: true, half: true }, { name: "date", label: "Date", type: "date", required: true }]} />}
        {can(a, "inventory.manage") && <FormDialog op="save_product" title="Edit product" button="Edit" variant="outline" fields={f} initial={initialFrom(p, f)} fixed={{ id, updated_at: p.updated_at, classification_code: p.classification_code }} />}
      </PageHead>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="In stock" value={qty(n)} tone={Number(p.minimum_stock) > 0 && n < Number(p.minimum_stock) ? "bad" : undefined} note={Number(p.minimum_stock) > 0 ? `Warn below ${qty(p.minimum_stock)}` : undefined} /><Stat label="Selling price" value={rm(p.selling_price)} /><Stat label="Average cost" value={n ? rm(value / n) : "-"} /><Stat label="Value at cost" value={rm(value)} /></div>
      <div className="mt-5"><Facts items={[["Category", p.product_categories?.name], ["Brand", p.brand], ["Model", p.model], ["Usual supplier", p.suppliers?.name], ["Tracking", ind ? "Every piece separately" : "By quantity"], ["Description", p.description]]} /></div>
      <Files type="product_photo" reference="product" id={id} canAdd={can(a, "inventory.manage")} title="Photos" />
      {ind ? <Section title="Pieces"><DataTable label="Pieces" rows={items} id={(r) => r.id} href={(r) => `/inventory/item/${r.id}`} empty="No pieces yet. Record a purchase to add one." cols={[{ label: "Serial number", cell: (r) => r.serial_number ?? "No serial number", on: "title" }, { label: "Condition", cell: (r) => words(r.condition ?? ""), on: "sub" }, { label: "Location", cell: (r) => r.inventory_locations?.location_name }, { label: "Status", cell: (r) => <Status value={r.status} /> }, { label: "Total cost", cell: (r) => (Number(r.total_cost) > 0 ? <><span className="md:hidden">Cost </span>{rm(r.total_cost)}</> : ""), num: true }, { label: "Price", cell: (r) => rm(r.final_selling_price ?? r.listing_price), num: true, on: "value" }]} /></Section>
        : <Section title="Where it is"><DataTable label="Locations" rows={live} id={(r) => r.id} empty="Out of stock." cols={[{ label: "Location", cell: (r) => r.inventory_locations?.location_name, on: "title" }, { label: "Cost", cell: (r) => rm(r.total_cost), num: true }, { label: "Quantity", cell: (r) => qty(r.quantity), num: true, on: "value" }]} /></Section>}
      <Section title="Movements"><DataTable label="Movements" rows={moves} id={(r) => r.id} empty="No movements yet." cols={[{ label: "Movement", cell: (r) => words(r.movement_type), on: "title" }, { label: "Date", cell: (r) => day(r.movement_date), on: "sub" }, { label: "Reason", cell: (r) => r.reason ?? "" }, { label: "Cost", cell: (r) => rm(r.total_cost), num: true }, { label: "Quantity", cell: (r) => (Number(r.quantity) > 0 ? `+${qty(r.quantity)}` : qty(r.quantity)), num: true, on: "value" }]} /></Section>
    </>
  );
}
