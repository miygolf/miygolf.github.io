"use client";
import { useState } from "react";
import { FileUp } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { guess, parseCsv, toStatement, type Columns } from "@/lib/csv";
import { day } from "@/lib/dates";
import { amount } from "@/lib/money";
import { useSubmit } from "@/lib/use-submit";
/** Reads the CSV on this device and shows it first. Importing keeps statement lines only: nothing is posted to the accounts. */
export function ImportStatement({ bankId }: { bankId: string }) {
  const { send, pending, error } = useSubmit("import_statement");
  const [file, setFile] = useState<{ name: string; rows: string[][]; header: number } | null>(null), [cols, setCols] = useState<Columns | null>(null), [bad, setBad] = useState("");
  const pick = async (f?: File) => {
    setBad(""); if (!f) return;
    if (/\.(xlsx?|pdf)$/i.test(f.name)) return setBad("Choose the CSV version of the statement. Most banks offer it next to PDF; in Excel use Save as, CSV.");
    if (f.size > 3e6) return setBad("This file is too big. Export a shorter period.");
    const rows = parseCsv(await f.text()); const g = guess(rows);
    if (rows.length < 2) return setBad("No lines were found in this file.");
    setFile({ name: f.name, rows, header: g.header }); setCols(g.cols);
  };
  const width = file ? Math.max(...file.rows.map((r) => r.length)) : 0, r = file && cols ? toStatement(file.rows, file.header, cols) : null;
  const names = Array.from({ length: width }, (_, i) => (file!.header >= 0 && file!.rows[file!.header]![i]) || `Column ${i + 1}`);
  const col = (k: Exclude<keyof Columns, "description">, label: string) => <div className="space-y-1.5"><Label htmlFor={`c-${k}`}>{label}</Label><Select id={`c-${k}`} value={cols![k]} onChange={(e) => setCols({ ...cols!, [k]: +e.target.value })}>{k !== "date" && <option value={-1}>Not in this file</option>}{names.map((n, i) => <option key={i} value={i}>{n}</option>)}</Select></div>;
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <div><h2 className="text-base font-semibold">Import a bank statement</h2><p className="text-sm text-muted-foreground">CSV from your bank. Lines you already imported are skipped, and nothing is posted to the accounts.</p></div>
      {(error || bad) && <Alert variant="error">{error || bad}</Alert>}
      <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-sm font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-ring"><FileUp className="size-4" aria-hidden />{file ? file.name : "Choose a CSV file"}<input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
      {file && cols && r && <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{col("date", "Date")}<div className="space-y-1.5"><Label htmlFor="c-desc">Description</Label><Select id="c-desc" value={cols.description[0] ?? 1} onChange={(e) => setCols({ ...cols, description: [+e.target.value] })}>{names.map((n, i) => <option key={i} value={i}>{n}</option>)}</Select></div>{col("debit", "Money out")}{col("credit", "Money in")}{col("amount", "Amount with + or -")}{col("reference", "Reference")}</div>
        <ul className="divide-y rounded-lg border text-sm">{r.rows.slice(0, 5).map((x, i) => <li key={i} className="flex gap-3 px-3 py-2"><span className="min-w-0 flex-1"><span className="block truncate">{x.description}</span><span className="text-xs text-muted-foreground">{day(x.date)}</span></span><span className="num font-semibold">{x.credit ? `+${amount(x.credit)}` : `-${amount(x.debit)}`}</span></li>)}{!r.rows.length && <li className="px-3 py-4 text-muted-foreground">No lines can be read yet. Check the columns above.</li>}</ul>
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{r.rows.length} lines ready{r.skipped > 0 && `, ${r.skipped} without a date or amount left out`}</p><Button type="button" loading={pending} disabled={!r.rows.length} onClick={() => send({ bank_account_id: bankId, file_name: file.name, rows: r.rows }, () => { setFile(null); setCols(null); })}>Import {r.rows.length} lines</Button></div>
      </>}
    </div>
  );
}
