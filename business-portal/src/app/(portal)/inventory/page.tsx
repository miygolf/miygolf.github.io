import type { Metadata } from "next";
import { DataTable, PageHead, Pager, Stat, Tabs } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { CountForm } from "@/components/form/count-form";
import { FormDialog } from "@/components/form/form-dialog";
import type { Field } from "@/components/form/fields";
import { Status, words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { SIZE, db, isId, like, pageOf, paged, range, rows, rpc, suppliers, type Row, type Search } from "@/lib/data";
import { day, today } from "@/lib/dates";
import { productFields } from "@/lib/inventory";
import { fromSen, qty, rm, toSen } from "@/lib/money";
export const metadata: Metadata = { title: "Inventory" };
export default async function Inventory({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("inventory.view"), sp = await searchParams, tab = ["movements", "counts", "set-up"].includes(sp.tab ?? "") ? sp.tab! : "", page = pageOf(sp.page), q = like(sp.q), d = await db();
  const manage = can(a, "inventory.manage"), adjust = can(a, "inventory.adjust");
  const [cats, loc] = await Promise.all([rows(d.from("product_categories").select("id, name, is_active").order("sort").order("name")), rows(d.from("inventory_locations").select("id, location_name, is_default, is_active").order("is_default", { ascending: false }).order("location_name"))]);
  const places = loc.filter((l) => l.is_active).map((l) => ({ value: l.id as string, label: l.location_name as string }));
  let body, action;
  if (tab === "movements") {
    let s = d.from("inventory_movements").select("id, movement_type, quantity, unit_cost, total_cost, reason, movement_date, inventory_item_id, products!inner(id, product_name, sku), inventory_locations(location_name)", { count: "exact" }).order("movement_date", { ascending: false }).order("created_at", { ascending: false }).range(...range(page));
    if (q) s = s.or(`product_name.ilike.%${q}%,sku.ilike.%${q}%`, { referencedTable: "products" });
    const { rows: list, total } = await paged(s);
    body = <><Filters key="m" search="Product or SKU" /><DataTable label="Stock movements" rows={list} id={(r) => r.id} href={(r) => `/inventory/${r.products.id}`} empty="No stock movements yet." cols={[{ label: "Product", cell: (r) => r.products.product_name, on: "title" }, { label: "Movement", cell: (r) => [words(r.movement_type), r.reason].filter(Boolean).join(": "), on: "sub" }, { label: "Date", cell: (r) => day(r.movement_date) }, { label: "Location", cell: (r) => r.inventory_locations?.location_name ?? "" }, { label: "Cost", cell: (r) => rm(r.total_cost), num: true }, { label: "Quantity", cell: (r) => (Number(r.quantity) > 0 ? `+${qty(r.quantity)}` : qty(r.quantity)), num: true, on: "value" }]} /><Pager page={page} size={SIZE} total={total} params={sp} base="/inventory" /></>;
  } else if (tab === "counts") {
    const list = await rows(d.from("stock_counts").select("id, count_number, count_date, notes, inventory_locations(location_name), stock_count_items(expected_quantity, counted_quantity)").order("count_date", { ascending: false }).order("created_at", { ascending: false }).limit(50));
    const at = isId(sp.at) && places.some((x) => x.value === sp.at) ? sp.at : places[0]?.value ?? "";
    const [prod, stock] = adjust ? await Promise.all([rows(d.from("products").select("id, product_name, sku").eq("is_active", true).eq("track_individually", false).order("product_name")), rows(d.from("inventory_items").select("product_id, quantity").eq("location_id", at).eq("is_individual", false).gt("quantity", 0))]) : [[], []];
    body = <>{adjust && prod.length > 0 && <CountForm key={at} places={places} at={at} today={today()} products={prod.map((x) => ({ id: x.id, name: x.product_name, sku: x.sku, expected: stock.filter((y) => y.product_id === x.id).reduce((t, y) => t + Number(y.quantity), 0) }))} />}
      <h2 className="mb-2.5 mt-7 text-base font-semibold">Earlier counts</h2><DataTable label="Counts" rows={list} id={(r) => r.id} empty="No stock count yet." cols={[{ label: "Number", cell: (r) => r.count_number, on: "title" }, { label: "Date", cell: (r) => `${day(r.count_date)}, ${r.inventory_locations?.location_name ?? ""}`, on: "sub" }, { label: "Result", cell: (r) => { const x = r.stock_count_items.filter((i: Row) => Number(i.expected_quantity) !== Number(i.counted_quantity)).length; return x ? `${x} ${x === 1 ? "difference" : "differences"} corrected` : "Everything matched"; } }, { label: "Products", cell: (r) => `${r.stock_count_items.length} counted`, num: true, on: "value" }]} /></>;
  } else if (tab === "set-up" && manage) {
    const lf: Field[] = [{ name: "name", label: "Name", required: true }, { name: "is_default", label: "Use this one by default", type: "check" }, { name: "is_active", label: "In use", type: "check" }], cf: Field[] = [lf[0]!, lf[2]!];
    const list = (title: string, what: "location" | "category", items: Row[], f: Field[]) => <section><div className="mb-2.5 flex items-center justify-between"><h2 className="text-base font-semibold">{title}</h2><FormDialog op="save_inventory_setup" title={what === "location" ? "New location" : "New category"} button="Add" size="sm" fields={f} initial={{ is_active: true }} fixed={{ what }} /></div><ul className="divide-y rounded-xl border bg-card">{items.map((x) => <li key={x.id} className="flex items-center gap-3 px-4 py-2.5 text-sm"><span className="min-w-0 flex-1 font-medium">{x.location_name ?? x.name}</span>{x.is_default && <Status value="active" label="Default" />}{!x.is_active && <Status value="inactive" />}<FormDialog op="save_inventory_setup" title="Edit" button="Edit" size="sm" variant="outline" fields={f} initial={{ name: x.location_name ?? x.name, is_default: !!x.is_default, is_active: x.is_active }} fixed={{ what, id: x.id }} /></li>)}</ul></section>;
    body = <div className="grid gap-6 lg:grid-cols-2">{list("Stock locations", "location", loc, lf)}{list("Product categories", "category", cats, cf)}</div>;
  } else {
    const [rep, sup] = await Promise.all([rpc("report_inventory", { p_business: a.businessId }), manage ? suppliers() : []]);
    let list: Row[] = rep.rows; const all = list.length;
    list = sp.status === "inactive" ? list.filter((r) => !r.is_active) : list.filter((r) => r.is_active || r.quantity > 0);
    if (sp.type) list = list.filter((r) => r.classification === sp.type);
    if (sp.category) list = list.filter((r) => r.category === cats.find((c) => c.id === sp.category)?.name);
    if (sp.status === "low") list = list.filter((r) => r.low); if (sp.status === "in_stock") list = list.filter((r) => Number(r.quantity) > 0); if (sp.status === "out") list = list.filter((r) => Number(r.quantity) === 0);
    if (q) list = list.filter((r) => `${r.name} ${r.sku} ${r.brand ?? ""} ${r.model ?? ""}`.toLowerCase().includes(q.toLowerCase()));
    const f = productFields({ categories: cats.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name })), suppliers: sup });
    if (manage) action = <FormDialog op="save_product" title="New product" button="Add product" openOn="product" draft="product" fields={f} initial={{ classification: "new", is_active: true, minimum_stock: "0" }} go="/inventory/{id}" />;
    body = <>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="In stock" value={`${qty(rep.quantity)} pcs`} note={`${qty(rep.new_quantity)} new, ${qty(rep.preloved_quantity)} preloved`} /><Stat label="Value at cost" value={rm(rep.value)} /><Stat label="Low stock" value={rep.low_stock} href="/inventory?status=low" tone={rep.low_stock > 0 ? "bad" : undefined} /><Stat label="Unsold over 90 days" value={rm(rep.unsold_90_value)} /></div>
      <Filters key="p" search="Name, SKU or brand" selects={[{ name: "type", label: "Type", all: "Every type", options: [["new", "New"], ["preloved", "Preloved"], ["refurbished", "Refurbished"]] }, { name: "category", label: "Category", all: "Every category", options: cats.map((c) => [c.id, c.name]) }, { name: "status", label: "Stock", all: "All products", options: [["in_stock", "In stock"], ["low", "Low stock"], ["out", "Out of stock"], ["inactive", "Not active"]] }]} />
      <DataTable label="Products" rows={list.slice((page - 1) * SIZE, page * SIZE)} id={(r) => r.id} href={(r) => `/inventory/${r.id}`} empty={all ? "Nothing matches these filters." : "Add your first product to start."} cols={[{ label: "Product", cell: (r) => r.name, on: "title" }, { label: "Details", cell: (r) => [r.sku, r.brand, r.category].filter(Boolean).join(" · "), on: "sub" }, { label: "Type", cell: (r) => words(r.classification) }, { label: "Stock", cell: (r) => (r.low ? <Status value="low" label="Low stock" /> : "") }, { label: "Average cost each", cell: (r) => (Number(r.value) > 0 && Number(r.quantity) > 0 ? <><span className="md:hidden">Cost </span>{rm(fromSen(Math.round(toSen(r.value)! / Number(r.quantity))))}<span className="md:hidden"> each</span></> : ""), num: true }, { label: "Value at cost", cell: (r) => (Number(r.value) > 0 && Number(r.quantity) !== 1 ? <><span className="md:hidden">Stock worth </span>{rm(r.value)}</> : Number(r.value) > 0 ? <span className="max-md:hidden">{rm(r.value)}</span> : ""), num: true }, { label: "Selling price", cell: (r) => <><span className="md:hidden">Sells for </span>{rm(r.selling_price)}</>, num: true }, { label: "Quantity", cell: (r) => <>{qty(r.quantity)}<span className="text-xs font-normal text-muted-foreground md:hidden"> in stock</span></>, num: true, on: "value" }]} />
      <Pager page={page} size={SIZE} total={list.length} params={sp} base="/inventory" /></>;
  }
  return <><PageHead title="Inventory">{action}</PageHead><Tabs base="/inventory" current={tab} tabs={[["", "Products"], ["movements", "Movements"], ["counts", "Stock counts"], ...(manage ? [["set-up", "Set-up"] as [string, string]] : [])]} />{body}</>;
}
