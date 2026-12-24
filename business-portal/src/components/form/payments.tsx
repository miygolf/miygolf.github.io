"use client";
import { Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { Option } from "./fields";

export interface PayChoices { methods: Option[]; accounts: Option[] }
export interface PayRow { amount: string; method: string; bank_account_id: string; reference: string }
export const firstPay = (c: PayChoices, amount = ""): PayRow => ({ amount, method: c.methods[0]?.value ?? "", bank_account_id: c.accounts[0]?.value ?? "", reference: "" });

/** Money taken at the same time; can be split over several methods (part cash, part DuitNow). */
export function Payments({ rows, choices, onChange, label = "Paid now", total }: { rows: PayRow[]; choices: PayChoices; onChange: (r: PayRow[]) => void; label?: string; total?: string }) {
  const set = (i: number, p: Partial<PayRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <fieldset className="space-y-3 rounded-xl border bg-muted/40 p-3.5">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      {!choices.accounts.length && <p className="text-sm text-muted-foreground">Add a bank or cash account under Banking first.</p>}
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-2 gap-2.5 border-b pb-3 last:border-0 last:pb-0">
          <div className="space-y-1.5"><Label htmlFor={`pay-a-${i}`}>Amount (RM)</Label><Input id={`pay-a-${i}`} className="num" inputMode="decimal" placeholder="0.00" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor={`pay-m-${i}`}>Method</Label><Select id={`pay-m-${i}`} value={r.method} onChange={(e) => set(i, { method: e.target.value })}>{choices.methods.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div>
          <div className="space-y-1.5"><Label htmlFor={`pay-b-${i}`}>Account</Label><Select id={`pay-b-${i}`} value={r.bank_account_id} onChange={(e) => set(i, { bank_account_id: e.target.value })}>{choices.accounts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div>
          <div className="space-y-1.5"><Label htmlFor={`pay-r-${i}`}>Reference</Label><div className="flex gap-1.5"><Input id={`pay-r-${i}`} value={r.reference} onChange={(e) => set(i, { reference: e.target.value })} />{rows.length > 1 && <button type="button" aria-label="Remove this payment" className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>}</div></div>
        </div>
      ))}
      <div className="flex flex-wrap gap-x-4">
        {total && rows.length === 1 && rows[0]!.amount !== total && <button type="button" className="min-h-11 text-sm font-semibold text-primary" onClick={() => set(0, { amount: total })}>Pay in full: RM {total}</button>}
        {rows.length < 4 && <button type="button" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary" onClick={() => onChange([...rows, firstPay(choices)])}><Plus className="size-4" aria-hidden /> Split payment</button>}
      </div>
    </fieldset>
  );
}
export const paid = (rows: PayRow[]) => rows.filter((r) => r.amount.trim() !== "" && Number(r.amount) !== 0);
