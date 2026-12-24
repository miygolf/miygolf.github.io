"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useHydrated } from "@/lib/use-hydrated";
import { useSubmit } from "@/lib/use-submit";
import type { Option } from "./fields";
/** Type what you counted. Lines left empty are not touched; differences are posted as stock adjustments. */
export function CountForm({ places, at, products, today }: { places: Option[]; at: string; products: { id: string; name: string; sku: string; expected: number }[]; today: string }) {
  const router = useRouter(), ready = useHydrated(), { send, pending, error } = useSubmit("record_stock_count");
  const [v, setV] = useState<Record<string, string>>({}), [notes, setNotes] = useState(""), [date, setDate] = useState(today);
  const done = products.filter((p) => (v[p.id] ?? "") !== ""), diff = done.filter((p) => Number(v[p.id]) !== p.expected).length;
  return (
    <form noValidate className="space-y-4 rounded-xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); send({ location_id: at, date, notes, items: done.map((p) => ({ product_id: p.id, counted: v[p.id] })) }, () => { setV({}); setNotes(""); }); }}>
      <div><h2 className="text-base font-semibold">Count your stock</h2><p className="text-sm text-muted-foreground">Fill in only what you counted. Preloved items are checked one by one on their own page.</p></div>
      {error && <Alert variant="error">{error}</Alert>}
      <div className="grid grid-cols-2 gap-3"><div className="space-y-1.5"><Label htmlFor="cl">Location</Label><Select id="cl" value={at} onChange={(e) => router.replace(`/inventory?tab=counts&at=${e.target.value}`, { scroll: false })}>{places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></div><div className="space-y-1.5"><Label htmlFor="cd">Date</Label><Input id="cd" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div></div>
      <ul className="divide-y rounded-xl border">{products.map((p) => <li key={p.id} className="flex items-center gap-3 px-3.5 py-2.5"><label htmlFor={p.id} className="min-w-0 flex-1 text-sm"><span className="block font-medium [overflow-wrap:anywhere]">{p.name}</span><span className="text-xs text-muted-foreground">{p.sku} · system says {p.expected}</span></label><Input id={p.id} className="num w-24 text-right" inputMode="decimal" value={v[p.id] ?? ""} onChange={(e) => setV((o) => ({ ...o, [p.id]: e.target.value }))} /></li>)}</ul>
      <div className="space-y-1.5"><Label htmlFor="cn">Notes</Label><Input id="cn" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{done.length} counted, {diff} different</p><Button type="submit" loading={pending} disabled={!ready || !done.length}>Save count</Button></div>
    </form>
  );
}
