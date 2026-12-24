import { toSen, fromSen } from "@/lib/money";
/** CSV text into rows. Handles quotes, commas or semicolons or tabs, and Windows line ends. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, ""), first = t.split(/\r?\n/).slice(0, 15).join("\n");
  const sep = [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const out: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quoted) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell.trim()); cell = ""; if (row.some(Boolean)) out.push(row); row = []; }
    else cell += c;
  }
  row.push(cell.trim()); if (row.some(Boolean)) out.push(row);
  return out;
}
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Malaysian statements write the day first: 05/03/2026, 5-Mar-26, 05032026, 2026-03-05. */
export function parseDate(v: string): string | null {
  const s = v.trim().split(/\s+\d{1,2}:\d{2}/)[0]!.trim(); let y: number, m: number, d: number, x: RegExpMatchArray | null;
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) [y, m, d] = [+x[1]!, +x[2]!, +x[3]!];
  else if ((x = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})$/))) [d, m, y] = [+x[1]!, +x[2]!, +x[3]!];
  else if ((x = s.match(/^(\d{1,2})[-/. ]?([A-Za-z]{3})[A-Za-z]*[-/. ,]*(\d{2,4})$/))) [d, m, y] = [+x[1]!, MON.indexOf(x[2]!.toLowerCase()) + 1, +x[3]!];
  else if ((x = s.match(/^(\d{2})(\d{2})(\d{4})$/))) [d, m, y] = [+x[1]!, +x[2]!, +x[3]!];
  else return null;
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  return y > 1990 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}
/** "1,234.50", "RM 20.00 CR", "(35.00)", "-35", "35.00-" into sen; the sign says money in (+) or out (-). */
export function parseAmount(v: string): number | null {
  let s = v.trim(); if (!s || s === "-") return null;
  const neg = /^\(.*\)$/.test(s) || /^-|-$/.test(s) || /\bDR\.?$/i.test(s);
  s = s.replace(/[(),\s]|RM|MYR|\b[CD]R\.?$/gi, "").replace(/^[-+]|[-+]$/g, "").replace(/[CD]R$/i, "");
  const n = toSen(s); return n === null ? null : neg ? -n : n;
}
export interface Columns { date: number; description: number[]; reference: number; debit: number; credit: number; amount: number }
export interface StatementRow { date: string; description: string; reference: string; debit: string; credit: string }
/** Finds the heading row and guesses which column is which. The person sees and can change the guess. */
export function guess(rows: string[][]): { header: number; cols: Columns } {
  const has = (r: string[], re: RegExp) => r.findIndex((c) => re.test(c));
  let header = rows.findIndex((r) => has(r, /date|tarikh/i) >= 0 && r.length > 2 && (has(r, /debit|credit|amount|withdraw|deposit|money|jumlah/i) >= 0));
  if (header < 0) header = -1;
  const h = header >= 0 ? rows[header]! : [];
  const debit = has(h, /debit|withdraw|money out|paid out|keluar/i), credit = has(h, /credit|deposit|money in|paid in|masuk/i);
  const same = debit >= 0 && debit === credit; // one "Debit/Credit" column
  const desc = h.flatMap((c, i) => (/desc|detail|particular|transaction type|remark|keterangan|butiran/i.test(c) ? [i] : []));
  return { header, cols: { date: Math.max(0, has(h, /date|tarikh/i)), description: desc.length ? desc : [1], reference: has(h, /ref/i), debit: same ? -1 : debit, credit: same ? -1 : credit, amount: same ? debit : debit < 0 && credit < 0 ? has(h, /amount|jumlah/i) : -1 } };
}
export function toStatement(rows: string[][], header: number, c: Columns): { rows: StatementRow[]; skipped: number } {
  const out: StatementRow[] = []; let skipped = 0;
  for (const r of rows.slice(header + 1)) {
    const date = parseDate(r[c.date] ?? ""); let sen: number | null;
    if (c.amount >= 0) sen = parseAmount(r[c.amount] ?? "");
    else { const o = parseAmount(r[c.debit] ?? ""), i = parseAmount(r[c.credit] ?? ""); sen = o === null && i === null ? null : Math.abs(i ?? 0) - Math.abs(o ?? 0); }
    if (!date || !sen) { skipped++; continue; }
    out.push({ date, description: c.description.map((i) => r[i] ?? "").filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 300), reference: (c.reference >= 0 ? r[c.reference] ?? "" : "").slice(0, 100), debit: sen < 0 ? fromSen(-sen) : "", credit: sen > 0 ? fromSen(sen) : "" });
  }
  return { rows: out, skipped };
}
