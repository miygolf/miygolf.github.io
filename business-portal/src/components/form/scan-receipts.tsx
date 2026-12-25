"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, FileText, Loader2, ScanLine, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { day, today } from "@/lib/dates";
import { fromSen, rm, toSen } from "@/lib/money";
import { Locked, isPdf, readLines } from "@/lib/read-document";
import type { BankLine, Booked, OpenEntry } from "@/lib/reconcile-scan";
import { readReceipt, sameAmount } from "@/lib/scan";
import { uploadFile, type Uploaded } from "@/lib/upload";
import { useSubmit } from "@/lib/use-submit";

interface Choice { value: string; label: string }
export interface ReceiptChoices { categories: (Choice & { activity: string })[]; activities: Choice[]; method: string }
interface Props { bankId: string; bank: BankLine[]; booked: Booked[]; entries: OpenEntry[]; choices: ReceiptChoices; canRecord: boolean }
interface Paper { key: string; file: File; name: string; date: string; total: string; note: string; reading: boolean }

/** Reads receipts and invoices on this device, finds the payment on the statement and files the paper with it. */
export function ScanReceipts(p: Props) {
  const [papers, setPapers] = useState<Paper[]>([]), queue = useRef<Promise<void>>(Promise.resolve());
  const change = (key: string, v: Partial<Paper>) => setPapers((l) => l.map((x) => (x.key === key ? { ...x, ...v } : x)));
  const add = (files: File[]) => {
    const list = files.map((file) => ({ key: crypto.randomUUID(), file, name: "", date: "", total: "", note: "", reading: true }));
    setPapers((l) => [...l, ...list]);
    for (const x of list) queue.current = queue.current.then(async () => {
      try {
        const r = readReceipt(await readLines(x.file, () => {}));
        change(x.key, { reading: false, name: r.name, date: r.date && r.date <= today() ? r.date : "", total: r.total ? fromSen(r.total) : "", note: r.total ? "" : "The total could not be read. Type it in." });
      } catch (e) {
        change(x.key, { reading: false, note: e instanceof Locked ? "This PDF has a password, so it cannot be read. Type the details." : "This could not be read. Type the details." });
      }
    });
  };
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4" data-scan-receipts>
      <div><h2 className="text-base font-semibold">Scan receipts and invoices</h2><p className="text-sm text-muted-foreground">Choose as many as you like. Each one is matched to its payment, and you confirm before it is saved.</p></div>
      <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-center text-sm font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-ring"><ScanLine className="size-4 shrink-0" aria-hidden />Take photos or choose files<input type="file" accept="image/*,application/pdf" multiple className="sr-only" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (l.length) add(l); }} /></label>
      {papers.map((x) => <Card key={x.key} paper={x} props={p} change={(v) => change(x.key, v)} remove={() => setPapers((l) => l.filter((y) => y.key !== x.key))} />)}
    </div>
  );
}

function Card({ paper: x, props: p, change, remove }: { paper: Paper; props: Props; change: (v: Partial<Paper>) => void; remove: () => void }) {
  const file = useSubmit("register_document"), expense = useSubmit("create_expense"), match = useSubmit("match_bank");
  const [busy, setBusy] = useState(false), [bad, setBad] = useState(""), [category, setCategory] = useState(""), [activity, setActivity] = useState(""), [paid, setPaid] = useState("");
  const [filed, setFiled] = useState<{ ref: string; label: string } | null>(null), [matched, setMatched] = useState(false);
  const stored = useRef<Partial<Record<"receipt" | "supplier_invoice", Uploaded>>>({}), registered = useRef(false), tried = useRef(false);
  const [thumb] = useState(() => (isPdf(x.file) ? "" : URL.createObjectURL(x.file)));
  useEffect(() => () => { if (thumb) URL.revokeObjectURL(thumb); }, [thumb]);

  const total = toSen(x.total) || null, date = x.date || null;
  const inBooks = sameAmount(p.booked.filter((b) => !b.hasFile), total, date);
  const onFile = sameAmount(p.booked.filter((b) => b.hasFile), total, date, 3);
  const onBank = sameAmount(p.bank, total, date);
  const out = onBank.filter((l) => l.amount < 0), line = out.find((l) => l.id === paid) ?? out[0];
  // once filed: the entry in the books that belongs to it, and the statement line with the same amount
  const entry = filed && p.entries.find((e) => e.refs.includes(filed.ref));
  const pair = entry ? sameAmount(p.bank, Math.abs(entry.amount), date ?? entry.date).find((l) => l.amount === entry.amount) : undefined;
  useEffect(() => { if (pair && entry && !tried.current) { tried.current = true; match.send({ bank_transaction_id: pair.id, line_ids: [entry.lineId] }, () => setMatched(true)); } });

  // a purchase keeps supplier invoices; everything else is a receipt
  const upload = async (type: "receipt" | "supplier_invoice"): Promise<Uploaded | null> => {
    const have = stored.current[type]; if (have) return have;
    setBusy(true); setBad("");
    const up = await uploadFile(x.file, type); setBusy(false);
    if ("error" in up) { setBad(up.error); return null; }
    return (stored.current[type] = up);
  };
  const paper = (up: Uploaded, type: string) => ({ document_type: type, file_path: up.path, file_name: x.file.name, mime_type: up.type, size_bytes: String(up.size) });
  const attach = async (b: Booked) => {
    const type = b.kind === "purchase" ? "supplier_invoice" : "receipt", up = await upload(type); if (!up) return;
    file.send({ ...paper(up, type), reference_type: b.kind, reference_id: b.id }, () => setFiled({ ref: b.id, label: b.number }));
  };
  const record = async () => {
    const up = await upload("receipt"); if (!up) return;
    const save = () => expense.send({ date: line?.date ?? (x.date || today()), category_id: category, activity_id: activity || p.choices.categories.find((c) => c.value === category)?.activity || "GEN", description: x.name || "Receipt", amount: x.total, pay: paid === "owner" ? "owner" : "bank", bank_account_id: paid === "owner" ? "" : p.bankId, method: paid === "owner" ? "" : p.choices.method, receipt_path: up.path },
      (d) => setFiled({ ref: String(d.id), label: String(d.number ?? "the expense") }));
    // the picture is registered first (once), then the expense takes it over
    if (registered.current) save(); else file.send(paper(up, "receipt"), () => { registered.current = true; save(); });
  };
  const error = bad || file.error || expense.error || match.error || Object.values(expense.errors)[0];
  const working = busy || file.pending || expense.pending;

  return (
    <div className="space-y-3 rounded-xl border p-3" data-receipt>
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {thumb ? <img src={thumb} alt="" className="size-14 shrink-0 rounded-lg border object-cover" /> : <FileText className="size-8 shrink-0 text-primary" aria-hidden />}
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{x.file.name}</p>
        <button type="button" onClick={remove} aria-label="Remove from this list" className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"><X className="size-4" aria-hidden /></button>
      </div>
      {x.reading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden />Reading…</p> : filed ? <>
        <p className="flex items-center gap-2 text-sm font-semibold text-success"><Check className="size-4" aria-hidden />Filed with {filed.label}{matched ? " and matched to the statement" : ""}</p>
        {error && <Alert variant="error">{error}</Alert>}
      </> : <>
        {x.note && <Alert>{x.note}</Alert>}
        {error && <Alert variant="error">{error}</Alert>}
        <div className="grid grid-cols-2 gap-2">
          <label className="col-span-2 text-xs font-medium">Shop or supplier<Input value={x.name} onChange={(e) => change({ name: e.target.value })} className="mt-1" /></label>
          <label className="min-w-0 text-xs font-medium">Date<Input type="date" max={today()} value={x.date} onChange={(e) => change({ date: e.target.value })} className="mt-1" /></label>
          <label className="min-w-0 text-xs font-medium">Total (RM)<Input inputMode="decimal" value={x.total} onChange={(e) => change({ total: e.target.value })} className="num mt-1 text-right" /></label>
        </div>
        {inBooks.slice(0, 3).map((b) => <div key={b.id} className="flex items-center gap-3 rounded-lg bg-muted/60 px-3 py-2 text-sm"><span className="min-w-0 flex-1"><span className="block [overflow-wrap:anywhere]">{b.label}</span><span className="text-xs text-muted-foreground">Already in your books · {b.number} · {day(b.date)}</span></span><Button type="button" size="sm" loading={working} onClick={() => attach(b)}>Attach</Button></div>)}
        {!inBooks.length && onFile.length > 0 && <Alert>{onFile[0]!.number} for {rm(fromSen(total!))} already has a receipt. Check this is not the same one.</Alert>}
        {!inBooks.length && !out.length && onBank.length > 0 && <Alert>This amount came <strong>in</strong> on {day(onBank[0]!.date)}. If this is your own invoice to a customer, record the payment in <Link className="font-semibold underline" href="/owed">Money owed</Link>.</Alert>}
        {total && p.canRecord && <details className="rounded-lg border px-3 py-2" open={!inBooks.length}>
          <summary className="min-h-9 cursor-pointer content-center text-sm font-semibold">{inBooks.length ? "It is a different payment" : "Record it as an expense"}</summary>
          <div className="space-y-2 pt-2">
            {line && paid !== "owner" && <p className="text-sm text-muted-foreground">On the statement: {day(line.date)} · {line.description}</p>}
            <label className="block text-xs font-medium">Category<Select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1"><option value="">Choose</option>{p.choices.categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></label>
            <label className="block text-xs font-medium">Activity<Select value={activity || p.choices.categories.find((c) => c.value === category)?.activity || "GEN"} onChange={(e) => setActivity(e.target.value)} className="mt-1">{p.choices.activities.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></label>
            <label className="block text-xs font-medium">Paid from<Select value={paid === "owner" ? "owner" : line?.id ?? ""} onChange={(e) => setPaid(e.target.value)} className="mt-1">{out.length ? out.map((l) => <option key={l.id} value={l.id}>This account, {day(l.date)}, {rm(fromSen(-l.amount))}</option>) : <option value="">This account</option>}<option value="owner">My own money</option></Select></label>
            <Button type="button" className="w-full" loading={working} disabled={!category} onClick={record}>Save {rm(fromSen(total))} with this receipt</Button>
          </div>
        </details>}
      </>}
    </div>
  );
}
