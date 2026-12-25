"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ScanLine, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { day, today } from "@/lib/dates";
import { amount, fromSen, rm } from "@/lib/money";
import { Locked, isPdf, readLines } from "@/lib/read-document";
import { readStatement, type Scanned } from "@/lib/scan";
import { uploadFile } from "@/lib/upload";
import { useSubmit } from "@/lib/use-submit";

/** Reads a statement on this device and shows every line first. Nothing is posted to the accounts. */
export function ScanStatement({ bankId }: { bankId: string }) {
  const router = useRouter(), { send, pending, error } = useSubmit("import_statement"), file = useSubmit("register_document");
  const [busy, setBusy] = useState(""), [bad, setBad] = useState(""), [files, setFiles] = useState<File[]>([]), [found, setFound] = useState<Scanned | null>(null), [locked, setLocked] = useState<{ wrong: boolean } | null>(null), [password, setPassword] = useState("");

  const read = async (list: File[], pass?: string) => {
    setBad(""); setFound(null); setLocked(null); setFiles(list);
    try {
      const text: string[] = [];
      for (const f of list) text.push(...(await readLines(f, setBusy, pass)));
      const r = readStatement(text, today());
      if (!r.lines.length) setBad("No statement lines could be read. Try the PDF from your bank, or a sharper, flat photo. A CSV file can be imported on the Match tab.");
      else setFound(r);
    } catch (e) {
      if (e instanceof Locked) setLocked({ wrong: e.wrong }); else setBad("This file could not be read. Check your connection and try again, or try another copy of the statement.");
    }
    setBusy("");
  };
  const drop = (i: number) => setFound((f) => f && { ...f, adds: null, lines: f.lines.filter((_, n) => n !== i) });
  const flip = (i: number) => setFound((f) => f && { ...f, adds: null, lines: f.lines.map((l, n) => (n !== i ? l : { ...l, unsure: false, amount: -l.amount, debit: l.credit, credit: l.debit })) });

  const save = () => {
    if (!found) return;
    const rows = found.lines.map(({ date, description, reference, debit, credit }) => ({ date, description, reference, debit, credit }));
    const last = rows.map((r) => r.date).sort().at(-1)!, closing = found.closing;
    send({ bank_account_id: bankId, file_name: files[0]?.name ?? "scan", rows }, async () => {
      // the statement itself is kept with the account, as proof
      for (const f of files) { const up = await uploadFile(f, "statement"); if (!("error" in up)) file.send({ document_type: "statement", file_path: up.path, file_name: f.name, mime_type: up.type, size_bytes: String(up.size), reference_type: "bank_account", reference_id: bankId }); }
      setFound(null); setFiles([]);
      router.replace(`/banking/${bankId}?tab=reconcile&to=${last > today() ? today() : last}${closing === null ? "" : `&closing=${fromSen(closing)}`}`, { scroll: false });
    });
  };

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4" data-scan-statement>
      <div><h2 className="text-base font-semibold">Scan a bank statement</h2><p className="text-sm text-muted-foreground">PDF from your bank, or photos of every page. It is read on this phone and you check it before it is saved.</p></div>
      {(bad || error || file.error) && <Alert variant="error">{error || file.error || bad}</Alert>}
      <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-center text-sm font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-ring"><ScanLine className="size-4 shrink-0" aria-hidden />{busy || (files.length ? `${files.length === 1 ? files[0]!.name : `${files.length} files`}` : "Choose the statement")}<input type="file" accept="application/pdf,image/*" multiple className="sr-only" disabled={!!busy} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (l.length) void read(l); }} /></label>
      {locked && <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void read(files, password); }}>
        <label className="min-w-0 flex-1 text-sm font-medium">{locked.wrong ? "That password was not right. Try again" : `This ${files.some(isPdf) ? "PDF" : "file"} has a password`}<Input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5" /></label><Button type="submit" disabled={!password}>Open</Button>
        <p className="w-full text-xs text-muted-foreground">The password is used on this phone only and is not saved. The kept copy stays locked with it.</p></form>}
      {found && <>
        {found.adds === true && <Alert variant="success">The balances add up.</Alert>}
        {found.adds === false && <Alert variant="error">The balances do not add up. Compare the lines with your statement: a line may be missing or read wrongly.</Alert>}
        <ul className="divide-y rounded-lg border text-sm">{found.lines.map((l, i) => <li key={i} className="flex items-center gap-2 px-3 py-2" data-scanned-line>
          <span className="min-w-0 flex-1"><span className="block [overflow-wrap:anywhere]">{l.description || "No description"}</span><span className="text-xs text-muted-foreground">{day(l.date)}{l.unsure && <span className="font-semibold text-destructive"> · check in or out</span>}</span></span>
          <button type="button" onClick={() => flip(i)} aria-label={`${l.amount > 0 ? "Money in" : "Money out"}, tap to change`} className="num min-h-11 shrink-0 rounded-md px-1.5 font-semibold hover:bg-muted">{l.amount > 0 ? `+${amount(l.credit)}` : `-${amount(l.debit)}`}</button>
          <button type="button" onClick={() => drop(i)} aria-label="Leave this line out" className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"><Trash2 className="size-4" aria-hidden /></button></li>)}</ul>
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{found.lines.length} lines{found.closing !== null && ` · closing ${rm(fromSen(found.closing))}`}</p><Button type="button" loading={pending} disabled={!found.lines.length} onClick={save}>Import {found.lines.length} lines</Button></div>
        <p className="text-xs text-muted-foreground">Tap an amount to change money in to money out. Lines you already imported are skipped.</p>
      </>}
    </div>
  );
}
