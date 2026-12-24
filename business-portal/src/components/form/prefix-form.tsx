"use client";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHydrated } from "@/lib/use-hydrated";
import { useSubmit } from "@/lib/use-submit";
const N: Record<string, string> = { asset: "Assets", credit_note: "Credit notes", debit_note: "Debit notes", expense: "Expenses", invoice: "Invoices", journal: "Accounting entries", opening: "Opening balances", payment: "Payments out", purchase: "Purchases", purchase_return: "Purchase returns", quotation: "Quotations", receipt: "Receipts", refund: "Refunds", sale: "Sales orders", sku: "Products (SKU)", stock_count: "Stock counts" };
export function PrefixForm({ prefixes }: { prefixes: { doc_type: string; prefix: string }[] }) {
  const ready = useHydrated(), { send, pending, error } = useSubmit("save_settings"), [v, setV] = useState(Object.fromEntries(prefixes.map((p) => [p.doc_type, p.prefix])));
  const changed = Object.fromEntries(prefixes.filter((p) => v[p.doc_type] !== p.prefix).map((p) => [p.doc_type, v[p.doc_type]]));
  return <form noValidate className="rounded-xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); send({ prefixes: changed }); }}>{error && <Alert variant="error" className="mb-3">{error}</Alert>}<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{prefixes.map((p) => <label key={p.doc_type} className="min-w-0 text-xs text-muted-foreground">{N[p.doc_type] ?? p.doc_type}<Input className="mt-1 text-foreground" maxLength={6} value={v[p.doc_type] ?? ""} onChange={(e) => setV({ ...v, [p.doc_type]: e.target.value.toUpperCase() })} /></label>)}</div><p className="mt-3 text-xs text-muted-foreground">New documents use the new letters. Numbers continue without gaps, and old documents keep theirs.</p><Button type="submit" className="mt-3" loading={pending} disabled={!ready || !Object.keys(changed).length}>Save</Button></form>;
}
