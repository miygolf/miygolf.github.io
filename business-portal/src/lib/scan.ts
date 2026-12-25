// Turns the text read from a statement, receipt or invoice into values. What comes out is only a suggestion:
// the person sees every value and can change it before anything is saved.
import { parseDate, type StatementRow } from "./csv";
import { fromSen, toSen } from "./money";

const MONTHS = "jan|feb|mar|mac|apr|may|mei|jun|jul|aug|ogos|sep|oct|okt|nov|dec|dis";
const MALAY: Record<string, string> = { mac: "mar", mei: "may", ogos: "aug", ogo: "aug", okt: "oct", dis: "dec" };
const english = (s: string) => s.replace(/\b(mac|mei|ogos|ogo|okt|dis)(?=[a-z]*\b)/gi, (m) => MALAY[m.toLowerCase()] ?? m);
const DATE = new RegExp(`\\b(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}[ -]?(?:${MONTHS})[a-z]*[ ,.-]*\\d{2,4})\\b`, "i");
const sen = (v: string) => toSen(v.replace(/,/g, "")) ?? 0;

/** The first date written in a piece of text, day before month. */
export function findDate(text: string): string | null {
  const m = text.match(DATE); return m ? parseDate(english(m[1]!.replace(/\s*,\s*/g, " "))) : null;
}

// ------------------------------------------------------------------ bank statements

/** An amount as statements print it: 1,234.50 with an optional sign, DR or CR after it (or a sign before). */
const MONEY = /(?<![\d.,])([-+])?(?:RM\s?)?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?![\d.]|,\d)\s?(CR\b|DR\b|[-+](?![\d]))?/gi;
const START = new RegExp(`^\\s*(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}(?:[/.-]\\d{2,4})?|\\d{1,2}[ -]?(?:${MONTHS})[a-z]*(?:[ -]?\\d{4}|[ -]\\d{2}(?![\\d.,]))?)(?=\\s|$)`, "i");
const OPENING = /(beginning|opening|previous)\s+balance|balance\s+(brought forward|b\/f)|baki\s+(awal|permulaan|mula|bawa)/i;
const CLOSING = /(ending|closing)\s+balance|balance\s+(carried forward|c\/f)|baki\s+(akhir|penutup)/i;
const FOOTER = /total\s+(debit|credit|withdrawal|deposit)|jumlah\s+(debit|kredit)|page\s+\d|muka surat|statement date|tarikh penyata|this is a computer|perhatian|note\s*:|important|protected by|ending balance|closing balance/i;

interface Amount { sen: number; sign: -1 | 0 | 1; at: number; end: number }
function amounts(line: string): Amount[] {
  return [...line.matchAll(MONEY)].map((m) => {
    const mark = (m[4] ?? m[1] ?? "").toUpperCase();
    return { sen: sen(`${m[2]}.${m[3]}`), sign: mark === "-" || mark === "DR" ? -1 : mark === "+" || mark === "CR" ? 1 : 0, at: m.index, end: m.index + m[0].length };
  });
}

export interface ScannedLine extends StatementRow {
  /** Money in is positive. */
  amount: number;
  /** True when in or out could not be worked out for certain: the person must look. */
  unsure: boolean;
}
export interface Scanned { lines: ScannedLine[]; opening: number | null; closing: number | null; /** true: every balance adds up; false: something does not; null: the statement shows no balances */ adds: boolean | null }

/** Reads the lines of a statement. `today` is only used when the statement never writes the year. */
export function readStatement(text: string[], today: string): Scanned {
  const all = text.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  // the year and month of the statement, for dates written as 05/12
  const dated = all.find((l) => /statement date|tarikh penyata|statement period|as at/i.test(l) && findDate(l));
  const ref = (dated && findDate(dated.slice(dated.search(/statement date|tarikh penyata|statement period|as at/i)))) || all.map(findDate).find(Boolean) || today;
  const toDate = (s: string): string | null => {
    const t = english(s.trim()), full = parseDate(t);
    if (full) return full;
    const year = +ref.slice(0, 4), m = t.match(/^(\d{1,2})[/.-](\d{1,2})$/) ?? t.match(/^(\d{1,2})[ -]?([a-z]{3})[a-z]*$/i);
    if (!m) return null;
    const d = parseDate(/^\d+$/.test(m[2]!) ? `${m[1]}/${m[2]}/${year}` : `${m[1]} ${m[2]} ${year}`);
    // a December line on a January statement belongs to the year before
    return d && +d.slice(5, 7) - +ref.slice(5, 7) > 6 ? `${year - 1}${d.slice(4)}` : d;
  };
  interface Raw { date: string; words: string[]; value: Amount; balance: number | null }
  const raw: Raw[] = [];
  let opening: number | null = null, closing: number | null = null, open: Raw | null = null, extra = 0;
  const signed = (a: Amount) => (a.sign === -1 ? -a.sen : a.sen);
  for (const line of all) {
    const money = amounts(line);
    if (OPENING.test(line)) { if (money.length && opening === null) opening = signed(money.at(-1)!); open = null; continue; }
    if (CLOSING.test(line)) { if (money.length) closing = signed(money.at(-1)!); open = null; continue; }
    const start = line.match(START), date = start && toDate(start[1]!);
    if (date && money.length) {
      // "amount balance" at the end of the line; a lone figure is the amount
      const value = money.length > 1 ? money.at(-2)! : money[0]!, balance = money.length > 1 ? signed(money.at(-1)!) : null;
      // some banks print the posting date and then the value date
      const rest = line.slice(start![0].length, value.at).trim().replace(new RegExp(`^${START.source.slice(4)}\\s*`, "i"), "");
      const tail = money.length > 1 ? "" : line.slice(value.end).trim();
      open = { date, words: [rest, tail].filter(Boolean), value, balance }; raw.push(open); extra = 0;
    } else if (open && !money.length && !date && extra < 3 && !FOOTER.test(line)) { open.words.push(line); extra++; }
    else open = null;
  }
  // some banks list the newest line first
  if (raw.length > 1 && raw[0]!.date > raw.at(-1)!.date) raw.reverse();
  let prev = opening, checked = 0, wrong = 0;
  const lines = raw.map((r): ScannedLine => {
    let value = signed(r.value), unsure = r.value.sign === 0;
    if (prev !== null && r.balance !== null) {
      const moved = r.balance - prev; checked++;
      if (Math.abs(moved) === r.value.sen) { value = moved; unsure = false; } else { wrong++; unsure = true; }
    }
    const description = r.words.join(" ").replace(/\s+/g, " ").slice(0, 300);
    if (unsure && r.value.sign === 0) value = /\b(cr|credit|received|from|deposit|masuk|dividend|hibah)\b/i.test(description) ? r.value.sen : -r.value.sen;
    prev = r.balance ?? (prev === null ? null : prev + value);
    return { date: r.date, description, reference: "", amount: value, unsure, debit: value < 0 ? fromSen(-value) : "", credit: value > 0 ? fromSen(value) : "" };
  }).filter((l) => l.amount !== 0);
  if (closing !== null && opening !== null) { checked++; if (opening + lines.reduce((t, l) => t + l.amount, 0) !== closing) wrong++; }
  return { lines, opening, closing: closing ?? raw.at(-1)?.balance ?? null, adds: wrong ? false : checked ? true : null };
}

// ------------------------------------------------------------------ receipts and invoices

export interface Receipt { name: string; date: string | null; total: number | null }
const NOT_TOTAL = /sub\s*-?\s*total|total\s*(qty|quantity|item|saving|discount|tax|sst|gst)|change|baki|tender|saving|jimat|rounding|total\s*unit/i;
const TOTALS = [/grand\s*total|amount\s*(due|payable)|jumlah\s*(perlu|besar|keseluruhan)|total\s*(due|payable|amount)|balance\s*due/i, /net+\s*(total|amount)|total\s*(sales|rm|myr|inclusive|incl)|rounded\s*total|jumlah/i, /\btotal\b/i];
const PAID = /\b(cash|tunai|visa|master|card|kad|debit|credit|e-?wallet|tng|touch|duitnow|paid|bayaran)\b/i;
const RINGGIT = /(?<![\d.])(?:RM|MYR)?\s?(\d{1,3}(?:,\d{3})+|\d+)\s?[.]\s?(\d{2})(?![\d.])/gi;

/** Reads the shop's name, the date and the total of a receipt or invoice. Missing values stay empty. */
export function readReceipt(text: string[]): Receipt {
  const all = text.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const inLine = (l: string) => [...l.matchAll(RINGGIT)].map((m) => sen(`${m[1]}.${m[2]}`)).filter((n) => n > 0);
  let total: number | null = null;
  for (const word of TOTALS) {
    for (let i = 0; i < all.length && total === null; i++) {
      const l = all[i]!;
      if (!word.test(l) || NOT_TOTAL.test(l)) continue;
      // the figure is on the same line, or alone on the next one
      total = inLine(l).at(-1) ?? (/^\D{0,6}\d[\d,]*\.\d{2}\D{0,3}$/.test(all[i + 1] ?? "") ? inLine(all[i + 1]!)[0] ?? null : null);
    }
    if (total !== null) break;
  }
  if (total === null) { const rest = all.filter((l) => !NOT_TOTAL.test(l) && !PAID.test(l)).flatMap(inLine); total = rest.length ? Math.max(...rest) : null; }
  const date = all.filter((l) => !/expir|valid|due date/i.test(l)).map(findDate).find(Boolean) ?? null;
  const name = all.slice(0, 8).find((l) => (l.match(/[a-z]/gi)?.length ?? 0) >= 4 && !/^(tax\s+)?(invoice|receipt|resit|invois|cash (bill|sale)|official)\b|welcome|thank|^date|^tel/i.test(l));
  return { name: (name ?? "").replace(/^[^\w]+|[^\w).]+$/g, "").slice(0, 120), date, total };
}

// ------------------------------------------------------------------ finding the same payment

export interface Dated { date: string; amount: number }
const apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
/** Records with exactly this amount, nearest date first. Without a date on the paper, every record with the amount. */
export function sameAmount<T extends Dated>(list: T[], total: number | null, date: string | null, days = 14): T[] {
  if (!total) return [];
  return list.filter((x) => Math.abs(x.amount) === total && (!date || apart(x.date, date) <= days)).sort((a, b) => (date ? apart(a.date, date) - apart(b.date, date) : b.date.localeCompare(a.date)));
}
