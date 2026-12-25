"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { localToIso } from "@/lib/dates";
import { deleteDraft, loadDraft, type DraftKind } from "@/lib/drafts";
import { fromSen, toSen } from "@/lib/money";
import type { OpName } from "@/lib/ops";
import { uploadFile } from "@/lib/upload";
import { useHydrated } from "@/lib/use-hydrated";
import { useSubmit } from "@/lib/use-submit";
import { FieldInput, type Field, type Values } from "./fields";
import { Payments, firstPay, paid, type PayChoices, type PayRow } from "./payments";

const visible = (f: Field, v: Values) => !f.when || f.when.slice(1).includes(String(v[f.when[0]] ?? ""));
const blank = (fields: Field[]): Values => Object.fromEntries(fields.map((f) => [f.name, f.type === "check" ? false : f.type === "multi" ? [] : ""]));

export interface FormProps {
  op: OpName; title: string; description?: React.ReactNode; fields?: Field[]; initial?: Values;
  /** Sent as they are, not shown (record ids, the kind of action). */
  fixed?: Record<string, unknown>;
  /** Wraps the shown fields into a list under this name (one-line returns and credits). */
  asList?: { name: string; fields: string[]; fixed?: Record<string, unknown> };
  /** A payment for one invoice or bill: whatever is above the balance stays a deposit. */
  invoice?: { id: string; owed: string; type?: "purchase" | "expense" };
  /** The same for several invoices at once: the oldest is paid first. */
  invoices?: { id: string; owed: string }[];
  /** Fields named "kind:reference" are sent together as a list of { kind, ref, amount } under this name. */
  pairs?: string;
  /** One quantity box per line, filled with what is still to come. */
  itemQty?: { name: string; key: string; rows: { id: string; label: string; left: string }[] };
  pay?: PayChoices; payLabel?: string; payTotal?: string;
  button?: React.ReactNode; variant?: ButtonProps["variant"]; size?: ButtonProps["size"]; className?: string;
  submit?: string; danger?: boolean; go?: string; draft?: DraftKind;
  /** Opens by itself when the address contains ?new=<this>. */
  openOn?: string;
  onSaved?: (data: Record<string, unknown>) => void;
}

/** One form for every simple record: fields are described by the page, saved through one checked server action. */
export function FormDialog(p: FormProps) {
  const router = useRouter(), path = usePathname(), search = useSearchParams(), uid = useId();
  const fields = p.fields ?? [];
  const start = () => ({ ...blank(fields), ...p.initial });
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Values>(start);
  const [pay, setPay] = useState<PayRow[]>([]);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [draftId, setDraftId] = useState<string | null>(null);
  const { send, reset, pending, error, errors } = useSubmit(p.op);
  const ready = useHydrated();
  const top = useRef<HTMLDivElement>(null);

  const show = (on: boolean) => {
    if (on) { setV(start()); setPay(p.pay ? [firstPay(p.pay)] : []); setCounts(Object.fromEntries((p.itemQty?.rows ?? []).map((r) => [r.id, r.left]))); setDraftId(null); reset(); }
    setOpen(on);
    if (!on && (search.get("new") || search.get("draft"))) router.replace(path, { scroll: false });
  };
  // ?new=expense opens the form; ?draft=<id> fills it with a draft kept on this phone (never posted without this review)
  const wantNew = p.openOn && search.get("new") === p.openOn, wantDraft = p.draft && search.get("draft");
  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      if (wantDraft) {
        const d = await loadDraft(wantDraft);
        if (off || !d || d.kind !== p.draft) return;
        const values: Values = { ...start(), ...d.values };
        if (d.photo) { const r = await uploadFile(d.photo, "receipt"); if (!("error" in r)) values.receipt_path = r.path; }
        if (off) return;
        setV(values); setPay([]); setDraftId(d.id); reset(d.id); setOpen(true);
      } else if (wantNew) show(true);
    });
    return () => { off = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantNew, wantDraft]);
  useEffect(() => { if (error) top.current?.scrollIntoView({ block: "nearest" }); }, [error]);

  const save = () => {
    const out: Record<string, unknown> = { ...p.fixed };
    for (const f of fields) if (visible(f, v)) out[f.name] = f.type === "datetime" ? localToIso(String(v[f.name] ?? "")) : v[f.name];
    if (p.asList) { const row: Record<string, unknown> = { ...p.asList.fixed }; for (const n of p.asList.fields) { row[n] = out[n]; delete out[n]; } out[p.asList.name] = [row]; }
    if (p.itemQty) out[p.itemQty.name] = p.itemQty.rows.filter((r) => Number(counts[r.id] || 0) > 0).map((r) => ({ [p.itemQty!.key]: r.id, quantity: counts[r.id] }));
    if (p.pay) out.payments = paid(pay);
    if (p.invoice) { const sen = Math.min(toSen(String(out.amount ?? "")) ?? 0, toSen(p.invoice.owed) ?? 0); out.allocations = sen > 0 ? [{ ...(p.invoice.type ? { document_type: p.invoice.type, document_id: p.invoice.id } : { invoice_id: p.invoice.id }), amount: fromSen(sen) }] : []; }
    if (p.invoices) { let left = toSen(String(out.amount ?? "")) ?? 0; out.allocations = p.invoices.flatMap((i) => { const sen = Math.min(left, toSen(i.owed) ?? 0); left -= sen; return sen > 0 ? [{ invoice_id: i.id, amount: fromSen(sen) }] : []; }); }
    if (p.pairs) { const list = fields.filter((f) => f.name.includes(":")); out[p.pairs] = list.map((f) => { const [kind, ref] = f.name.split(":"); const amount = out[f.name]; delete out[f.name]; return { kind, ref, amount }; }); }
    send(out, (data) => {
      if (draftId) void deleteDraft(draftId);
      show(false);
      p.onSaved?.(data);
      if (p.go) router.push(p.go.replace("{id}", String(data.id ?? "")));
    });
  };
  const errorFor = (name: string) => errors[name] ?? (p.asList?.fields.includes(name) ? errors[`${p.asList.name}.0.${name}`] : p.pairs && name.includes(":") ? errors[`${p.pairs}.${fields.filter((f) => f.name.includes(":")).findIndex((f) => f.name === name)}.amount`] : undefined);

  return (
    <Dialog open={open} onOpenChange={show}>
      {p.button !== null && <DialogTrigger asChild><Button type="button" variant={p.variant} size={p.size} className={p.className} disabled={!ready}>{p.button ?? p.title}</Button></DialogTrigger>}
      <DialogContent title={p.title} description={p.description} footer={<><DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose><Button type="submit" form={uid} loading={pending} variant={p.danger ? "destructive" : "default"}>{p.submit ?? "Save"}</Button></>}>
        <form id={uid} noValidate onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); save(); }} className="grid grid-cols-2 gap-x-3 gap-y-4">
          <div ref={top} className="col-span-2 empty:hidden">{error && <Alert variant="error">{error}</Alert>}</div>
          {fields.filter((f) => visible(f, v)).map((f) => (
            <div key={f.name} className={f.half ? "col-span-1 min-w-0" : "col-span-2 min-w-0"}>
              <FieldInput f={f} id={`${uid}-${f.name}`} value={v[f.name]} values={v} error={errorFor(f.name)} onChange={(x) => setV((o) => ({ ...o, [f.name]: x }))} />
            </div>
          ))}
          {p.itemQty && <div className="col-span-2 divide-y rounded-xl border">{p.itemQty.rows.map((r) => <label key={r.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm"><span className="min-w-0 flex-1">{r.label}</span><Input className="num w-24 text-right" inputMode="decimal" value={counts[r.id] ?? ""} onChange={(e) => setCounts((c) => ({ ...c, [r.id]: e.target.value }))} /></label>)}</div>}
          {p.pay && <div className="col-span-2"><Payments rows={pay} choices={p.pay} onChange={setPay} label={p.payLabel ?? "Paid now (leave empty if not paid yet)"} total={p.payTotal} /></div>}
        </form>
      </DialogContent>
    </Dialog>
  );
}
