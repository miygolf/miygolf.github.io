import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { Filters } from "@/components/data/filters";
import { Empty, PageHead, Section } from "@/components/data/table";
import { words } from "@/components/ui/status";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, like, rows, type Row, type Search } from "@/lib/data";
import { day } from "@/lib/dates";
import { rm, toSen } from "@/lib/money";
import { navFor } from "@/lib/nav";
import { reportsFor } from "@/lib/reports";
export const metadata: Metadata = { title: "Search" };
interface Hit { href: string; title: string; sub?: string; value?: string; icon?: LucideIcon }
const MAX = 6;
/** Looks everywhere this person may look. Every list is read through Row Level Security, so nothing hidden can turn up. */
export default async function SearchPage({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess(), sp = await searchParams, q = like(sp.q), d = await db(), w = `%${q}%`;
  const digits = q.replace(/\D/g, ""), number = /\d/.test(q), sen = /^(rm)?[\d ]+(\.\d{1,2})?$/i.test(q) ? toSen(q) : null, money = (col: string) => (sen ? `,${col}.eq.${(sen / 100).toFixed(2)}` : "");
  const phone = digits.length >= 4 ? `,phone_key.ilike.%${digits.replace(/^6?0/, "")}%` : "";
  const find = async (on: boolean, title: string, get: () => PromiseLike<Row[]>, hit: (r: Row) => Hit) => ({ title, hits: on && q.length > 1 ? (await get()).map(hit) : [] });
  const byParty = (sel: string, table: string, cols: string, party: string, order: string) => { const s = d.from(table).select(sel.replace("{!}", number ? "" : "!inner")).order(order, { ascending: false }).limit(MAX); return rows(number ? s.or(cols) : s.ilike(`${party}.name`, w)); };
  const found = (await Promise.all([
    find(can(a, "customers.view"), "Customers", () => rows(d.from("customers").select("id, name, phone, email").or(`name.ilike.${w},phone.ilike.${w},email.ilike.${w}${phone}`).order("name").limit(MAX)), (r) => ({ href: `/customers/${r.id}`, title: r.name, sub: r.phone ?? r.email ?? "" })),
    find(can(a, "coaching.view"), "Students", () => rows(d.from("students").select("id, handicap, customers!inner(name, phone)").ilike("customers.name", w).limit(MAX)), (r) => ({ href: `/coaching/students/${r.id}`, title: r.customers.name, sub: r.customers.phone ?? "" })),
    find(can(a, "sales.view", "coaching.view"), "Invoices", () => byParty("id, invoice_number, issue_date, total, balance, customers{!}(name)", "invoices", `invoice_number.ilike.${w}${money("total")}${money("balance")}`, "customers", "issue_date"), (r) => ({ href: `/invoices/${r.id}`, title: `${r.invoice_number} · ${r.customers?.name ?? ""}`, sub: `${day(r.issue_date)}${Number(r.balance) > 0 ? `, ${rm(r.balance)} unpaid` : ""}`, value: rm(r.total) })),
    find(can(a, "payments.record", "sales.view", "coaching.payments"), "Payments", () => byParty("id, payment_number, payment_date, amount, method, reference, customers{!}(name)", "payments", `payment_number.ilike.${w},reference.ilike.${w}${money("amount")}`, "customers", "payment_date"), (r) => ({ href: `/payments/${r.id}`, title: `${r.payment_number}${r.customers?.name ? ` · ${r.customers.name}` : ""}`, sub: [day(r.payment_date), words(r.method), r.reference].filter(Boolean).join(", "), value: rm(r.amount) })),
    find(can(a, "sales.view"), "Sales", () => byParty("id, sale_number, sale_date, status, total, customers{!}(name)", "sales", `sale_number.ilike.${w}${money("total")}`, "customers", "sale_date"), (r) => ({ href: `/sales/${r.id}`, title: `${r.sale_number} · ${r.customers?.name ?? ""}`, sub: `${day(r.sale_date)}, ${words(r.status).toLowerCase()}`, value: rm(r.total) })),
    find(can(a, "expenses.view"), "Expenses", () => rows(d.from("expenses").select("id, expense_number, expense_date, description, amount").or(`description.ilike.${w},expense_number.ilike.${w},reference.ilike.${w}${money("amount")}`).order("expense_date", { ascending: false }).limit(MAX)), (r) => ({ href: `/expenses/${r.id}`, title: r.description, sub: `${day(r.expense_date)}, ${r.expense_number}`, value: rm(r.amount) })),
    find(can(a, "inventory.view"), "Products", () => rows(d.from("products").select("id, product_name, sku, brand, model, selling_price").or(`product_name.ilike.${w},sku.ilike.${w},brand.ilike.${w},model.ilike.${w}`).order("product_name").limit(MAX)), (r) => ({ href: `/inventory/${r.id}`, title: r.product_name, sub: r.sku, value: rm(r.selling_price) })),
    find(can(a, "inventory.view"), "Single pieces", () => rows(d.from("inventory_items").select("id, serial_number, status, products(product_name)").ilike("serial_number", w).limit(MAX)), (r) => ({ href: `/inventory/item/${r.id}`, title: `S/N ${r.serial_number}`, sub: `${r.products?.product_name ?? ""}, ${words(r.status).toLowerCase()}` })),
    find(can(a, "purchases.view"), "Purchases", () => byParty("id, purchase_number, purchase_date, total, suppliers{!}(name)", "purchases", `purchase_number.ilike.${w},supplier_invoice_number.ilike.${w}${money("total")}`, "suppliers", "purchase_date"), (r) => ({ href: `/purchases/${r.id}`, title: `${r.purchase_number} · ${r.suppliers?.name ?? ""}`, sub: day(r.purchase_date), value: rm(r.total) })),
    find(can(a, "suppliers.view"), "Suppliers", () => rows(d.from("suppliers").select("id, name, phone").or(`name.ilike.${w},phone.ilike.${w}`).order("name").limit(MAX)), (r) => ({ href: `/suppliers/${r.id}`, title: r.name, sub: r.phone ?? "" })),
  ])).filter((g) => g.hits.length);
  const lower = q.toLowerCase(), has = (...t: string[]) => t.some((x) => x.toLowerCase().includes(lower));
  const pages: Hit[] = [...navFor(a).filter((n) => has(n.label)).map((n) => ({ href: n.href, title: n.label, icon: n.icon })), ...reportsFor(a).filter((r) => has(r.title, r.about)).map((r) => ({ href: `/reports/${r.slug}`, title: r.title, sub: `Report. ${r.about}` }))];
  const list = (h: Hit[]) => <ul className="divide-y overflow-hidden rounded-xl border bg-card">{h.map((x) => <li key={x.href}><Link href={x.href} className="flex min-h-13 items-center gap-3 px-4 py-2 hover:bg-muted">{x.icon && <x.icon className="size-5 shrink-0 text-primary" aria-hidden />}<span className="min-w-0 flex-1"><span className="block text-sm font-medium [overflow-wrap:anywhere]">{x.title}</span>{x.sub && <span className="block truncate text-xs text-muted-foreground">{x.sub}</span>}</span>{x.value && <span className="num text-sm font-semibold">{x.value}</span>}<ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /></Link></li>)}</ul>;
  return (
    <>
      <PageHead title="Search" sub={q ? undefined : "A name, phone number, document number, serial number or amount"} />
      <Filters search="Search everything" focus />
      {q.length === 1 && <p className="text-sm text-muted-foreground">Type one more letter.</p>}
      {found.map((g) => <Section key={g.title} title={g.title} className="mt-5">{list(g.hits)}</Section>)}
      {q.length > 1 && !found.length && !pages.length && <Empty>Nothing found for “{sp.q}”.</Empty>}
      {q.length !== 1 && pages.length > 0 && <Section title={q ? "Pages and reports" : "Go to"} className="mt-5">{list(q ? pages.slice(0, 8) : pages)}</Section>}
    </>
  );
}
