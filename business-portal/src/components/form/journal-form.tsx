"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { addSen, amount, fromSen } from "@/lib/money";
import { useHydrated } from "@/lib/use-hydrated";
import { useSubmit } from "@/lib/use-submit";
import { Combo, type Option } from "./fields";
interface L { k: string; account_id: string; debit: string; credit: string }
export function JournalForm({ accounts, activities, today }: { accounts: Option[]; activities: Option[]; today: string }) {
  const router = useRouter(), ready = useHydrated(), { send, pending, error } = useSubmit("create_journal");
  const [h, setH] = useState({ date: today, description: "", reference: "", activity_id: "GEN" }), [ls, setLs] = useState<L[]>([{ k: "a", account_id: "", debit: "", credit: "" }, { k: "b", account_id: "", debit: "", credit: "" }]);
  const set = (k: string, o: Partial<L>) => setLs((x) => x.map((l) => (l.k === k ? { ...l, ...o } : l))), dr = addSen(ls.map((l) => l.debit)), cr = addSen(ls.map((l) => l.credit));
  return (
    <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); send({ ...h, lines: ls.map(({ account_id, debit, credit }) => ({ account_id, debit, credit, activity_id: h.activity_id })) }, (d) => router.push(`/transactions/${d.id}`)); }}>
      {error && <Alert variant="error">{error}</Alert>}
      <div className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4"><div className="space-y-1.5"><Label htmlFor="jd">Date</Label><Input id="jd" type="date" max={today} value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} /></div><div className="space-y-1.5"><Label htmlFor="ja">Activity</Label><Select id="ja" value={h.activity_id} onChange={(e) => setH({ ...h, activity_id: e.target.value })}>{activities.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div><div className="col-span-2 space-y-1.5"><Label htmlFor="jt">Description</Label><Input id="jt" value={h.description} onChange={(e) => setH({ ...h, description: e.target.value })} /></div><div className="col-span-2 space-y-1.5"><Label htmlFor="jr">Reference</Label><Input id="jr" value={h.reference} onChange={(e) => setH({ ...h, reference: e.target.value })} /></div></div>
      {ls.map((l, i) => <div key={l.k} className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 sm:grid-cols-4"><div className="col-span-2 space-y-1.5"><Label htmlFor={`a${i}`}>Account</Label><Combo id={`a${i}`} value={l.account_id} options={accounts} onChange={(v) => set(l.k, { account_id: v })} /></div><div className="space-y-1.5"><Label htmlFor={`dr${i}`}>Debit (RM)</Label><Input id={`dr${i}`} className="num" inputMode="decimal" value={l.debit} onChange={(e) => set(l.k, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} /></div><div className="space-y-1.5"><Label htmlFor={`cr${i}`}>Credit (RM)</Label><Input id={`cr${i}`} className="num" inputMode="decimal" value={l.credit} onChange={(e) => set(l.k, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} /></div>{ls.length > 2 && <button type="button" onClick={() => setLs(ls.filter((x) => x.k !== l.k))} className="col-span-2 inline-flex min-h-11 items-center gap-1.5 justify-self-start text-sm font-medium text-destructive sm:col-span-4"><Trash2 className="size-4" aria-hidden /> Remove line</button>}</div>)}
      <Button type="button" variant="outline" onClick={() => setLs([...ls, { k: crypto.randomUUID(), account_id: "", debit: "", credit: "" }])}><Plus aria-hidden /> Add a line</Button>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"><p className="num text-sm">Debit {amount(fromSen(dr))}, credit {amount(fromSen(cr))}. <b className={dr === cr && dr > 0 ? "text-success" : "text-destructive"}>{dr === cr && dr > 0 ? "Balanced" : `Difference ${amount(fromSen(Math.abs(dr - cr)))}`}</b></p><Button type="submit" loading={pending} disabled={!ready || dr !== cr || dr === 0}>Save journal</Button></div>
    </form>
  );
}
