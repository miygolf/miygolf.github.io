"use client";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useOnline } from "@/components/pwa/pwa";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Status } from "@/components/ui/status";
import { dateTime, today } from "@/lib/dates";
import { deleteDraft, draftOwner, listDrafts, saveDraft, type Draft, type DraftKind } from "@/lib/drafts";
import { rm, toSen } from "@/lib/money";
import { shrink } from "@/lib/upload";
import { useHydrated } from "@/lib/use-hydrated";
import { FieldInput, type Field } from "./fields";

const money: Field = { name: "amount", label: "Amount (RM)", type: "money", required: true, half: true }, date: Field = { name: "date", label: "Date", type: "date", required: true, half: true };
const KINDS: Record<DraftKind, { name: string; to: string; fields: Field[]; start: () => Record<string, string> }> = {
  expense: { name: "Expense", to: "/expenses", start: () => ({ date: today(), pay: "bank" }), fields: [money, date, { name: "description", label: "What was it for?", required: true }, { name: "pay", label: "How was it paid?", type: "select", required: true, options: [{ value: "bank", label: "From a business account" }, { value: "owner", label: "With the owner's own money" }, { value: "later", label: "Not paid yet" }] }] },
  transaction: { name: "Other money", to: "/transactions", start: () => ({ date: today(), type: "drawing" }), fields: [{ name: "type", label: "What happened?", type: "select", required: true, options: [{ value: "drawing", label: "The owner took money out" }, { value: "capital", label: "The owner put money in" }, { value: "transfer", label: "Moved between accounts" }, { value: "income", label: "Other income" }] }, money, date, { name: "description", label: "Note" }] },
  product: { name: "Product", to: "/inventory", start: () => ({ classification: "new" }), fields: [{ name: "classification", label: "Type", type: "select", required: true, options: [{ value: "new", label: "New" }, { value: "preloved", label: "Preloved (used)" }, { value: "refurbished", label: "Refurbished" }] }, { name: "product_name", label: "Product name", required: true }, { name: "brand", label: "Brand", half: true }, { name: "model", label: "Model", half: true }, { name: "selling_price", label: "Selling price (RM)", type: "money", half: true }] },
};
/** Works without a connection. A draft is only a note on this phone until it is opened, checked and saved in the normal form. */
export function Drafts() {
  const online = useOnline(), ready = useHydrated(), [list, setList] = useState<Draft[] | null>(null), [edit, setEdit] = useState<Draft | null>(null), [err, setErr] = useState<Record<string, string>>({}), [broken, setBroken] = useState(false);
  const load = useCallback(() => { listDrafts().then(setList, () => { setBroken(true); setList([]); }); }, []);
  useEffect(() => { load(); addEventListener("drafts-changed", load); return () => removeEventListener("drafts-changed", load); }, [load]);
  const start = (kind: DraftKind) => { setErr({}); setEdit({ id: crypto.randomUUID(), kind, values: KINDS[kind].start(), savedAt: "", owner: draftOwner() }); };
  const save = async () => {
    if (!edit) return; const e: Record<string, string> = {};
    for (const f of KINDS[edit.kind].fields) { const x = edit.values[f.name] ?? ""; if (f.required && !x.trim()) e[f.name] = "Please fill this in"; else if (f.type === "money" && x && !((toSen(x) ?? 0) > 0)) e[f.name] = "Enter an amount like 25.50"; }
    setErr(e); if (Object.keys(e).length) return;
    try { await saveDraft({ ...edit, savedAt: new Date().toISOString() }); setEdit(null); toast.success("Draft kept on this phone"); } catch { toast.error("This browser could not keep the draft."); }
  };
  return (
    <main className="mx-auto min-h-dvh w-full max-w-xl px-4 pb-16 pt-[calc(env(safe-area-inset-top,0px)+1.25rem)]">
      {/* full page loads on purpose: they also work when the app itself was opened offline */}
      <a href="/more" className="inline-flex min-h-11 items-center text-sm font-medium text-muted-foreground hover:text-foreground">Back to the portal</a>
      <h1 className="text-2xl font-semibold tracking-tight">Drafts on this phone</h1>
      <p className="mt-1 text-sm text-muted-foreground">Write things down without a connection. Nothing is posted until you open a draft online, check it and save it.</p>
      {broken && <Alert variant="error" className="mt-4">This browser does not allow drafts to be kept. Private browsing is a common reason.</Alert>}
      <div className="mt-5 grid grid-cols-3 gap-2">{(Object.keys(KINDS) as DraftKind[]).map((k) => <Button key={k} type="button" variant={k === "expense" ? "default" : "outline"} className="px-2" disabled={!ready} onClick={() => start(k)}>{KINDS[k].name}</Button>)}</div>
      {list?.length === 0 && <p className="mt-6 rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">No drafts.</p>}
      <ul className="mt-5 space-y-3">{list?.map((d) => (
        <li key={d.id} className="rounded-xl border bg-card p-4 text-sm" data-draft>
          <div className="flex justify-between gap-3"><span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{d.values.description || d.values.product_name || KINDS[d.kind].name}</span><span className="num shrink-0 font-semibold">{d.values.amount ? rm(d.values.amount) : ""}</span></div>
          <p className="mt-1 text-xs text-muted-foreground">{KINDS[d.kind].name}, written {dateTime(d.savedAt)}{d.photo ? ", with photo" : ""}</p><div className="mt-2"><Status value="draft" label="Not posted" /></div>
          <div className="mt-3 flex flex-wrap gap-2">{online ? <Button asChild size="sm"><a href={`${KINDS[d.kind].to}?draft=${d.id}`}>Check and save</a></Button> : <span className="self-center text-xs text-muted-foreground">Send when you are online</span>}<Button size="sm" variant="outline" onClick={() => { setErr({}); setEdit(d); }}>Edit</Button><Button size="sm" variant="ghost" onClick={() => { if (confirm("Delete this draft from the phone?")) void deleteDraft(d.id); }}>Delete</Button></div>
        </li>))}</ul>
      <Dialog open={!!edit} onOpenChange={(o) => { if (!o) setEdit(null); }}>
        {edit && <DialogContent title={`${KINDS[edit.kind].name} draft`} footer={<><Button type="button" variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button type="submit" form="draft-form">Keep draft</Button></>}>
          <form id="draft-form" noValidate className="grid grid-cols-2 gap-x-3 gap-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {edit.kind === "expense" && <div className="col-span-2"><label className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-dashed text-sm font-medium">{edit.photo ? "Receipt photo added. Tap to replace" : "Take a photo of the receipt"}<input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const b = await shrink(f); setEdit((x) => x && { ...x, photo: b }); } catch { toast.error("This picture could not be read."); } }} /></label></div>}
            {KINDS[edit.kind].fields.map((f) => <div key={f.name} className={f.half ? "min-w-0" : "col-span-2 min-w-0"}><FieldInput f={f} id={`d-${f.name}`} value={edit.values[f.name] ?? ""} values={edit.values} error={err[f.name]} onChange={(v) => setEdit((x) => x && { ...x, values: { ...x.values, [f.name]: String(v) } })} /></div>)}
          </form></DialogContent>}
      </Dialog>
    </main>
  );
}
