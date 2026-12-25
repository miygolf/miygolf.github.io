import "server-only";
import { db, rows, type Row } from "./data";
import { addDays } from "./dates";

const sen = (v: unknown) => Math.round(Number(v) * 100);
/** Money out that the bank statement itself is enough proof of. */
const NO_PAPER = ["bank_entry", "transfer", "owner_drawing", "sst_payment"];

export interface BankLine { id: string; date: string; description: string; amount: number }
export interface Payment extends BankLine { state: "proof" | "missing" | "unmatched" | "statement"; attach?: { type: "receipt" | "supplier_invoice"; reference: "expense" | "purchase" | "asset"; id: string; label: string } }
export interface Booked { id: string; kind: "expense" | "purchase"; number: string; date: string; amount: number; label: string; hasFile: boolean }
export interface OpenEntry { lineId: string; amount: number; date: string; refs: string[] }

/** Everything the scanner compares a piece of paper with: the statement lines of this account and what is in the books. */
export async function scanData(bankId: string, start: string, end: string, today: string, open: Row[]) {
  const d = await db(), since = addDays(today, -400);
  const [lines, expenses, purchases] = await Promise.all([
    rows(d.from("bank_transactions").select("id, transaction_date, description, debit, credit, reconciliation_status").eq("bank_account_id", bankId).neq("reconciliation_status", "ignored").gte("transaction_date", since).order("transaction_date").limit(1000)),
    rows(d.from("expenses").select("id, expense_number, expense_date, description, amount, receipt_url, approval_status").neq("approval_status", "rejected").gte("expense_date", since).order("expense_date", { ascending: false }).limit(1000)),
    rows(d.from("purchases").select("id, purchase_number, supplier_invoice_number, purchase_date, total, suppliers(name)").neq("status", "cancelled").gte("purchase_date", since).order("purchase_date", { ascending: false }).limit(1000)),
  ]);
  const line = (x: Row): BankLine => ({ id: x.id, date: x.transaction_date, description: x.description || "No description", amount: sen(x.credit) - sen(x.debit) });
  const out = lines.filter((x) => sen(x.debit) > 0 && x.transaction_date >= start && x.transaction_date <= end);

  // what each matched or open ledger line came from
  const matches = out.length ? await rows(d.from("bank_matches").select("bank_transaction_id, journal_entry_lines(journal_entry_id)").in("bank_transaction_id", out.map((x) => x.id))) : [];
  const entryIds = [...new Set([...matches.map((m) => m.journal_entry_lines?.journal_entry_id as string), ...open.map((o) => o.journal_entry_id as string)].filter(Boolean))];
  const entries = entryIds.length ? await rows(d.from("journal_entries").select("id, source_type, source_id").in("id", entryIds)) : [];
  const payIds = entries.filter((e) => e.source_type === "payment").map((e) => e.source_id as string);
  const allocs = payIds.length ? await rows(d.from("payment_allocations").select("payment_id, document_type, document_id").in("payment_id", payIds).is("voided_at", null)) : [];
  const refsOf = (e: Row | undefined): string[] => !e ? [] : e.source_type === "payment" ? allocs.filter((a) => a.payment_id === e.source_id).map((a) => a.document_id as string) : e.source_id ? [e.source_id as string] : [];

  const ids = [...new Set([...expenses.map((x) => x.id as string), ...purchases.map((x) => x.id as string), ...entries.filter((e) => e.source_type === "asset").map((e) => e.source_id as string)])];
  const docs: Row[] = [];
  for (let n = 0; n < ids.length; n += 200) docs.push(...(await rows(d.from("documents").select("reference_id").in("reference_id", ids.slice(n, n + 200)))));
  const filed = new Set([...docs.map((x) => x.reference_id as string), ...expenses.filter((x) => x.receipt_url).map((x) => x.id as string)]);

  const booked: Booked[] = [
    ...expenses.map((x): Booked => ({ id: x.id, kind: "expense", number: x.expense_number, date: x.expense_date, amount: sen(x.amount), label: x.description, hasFile: filed.has(x.id) })),
    ...purchases.map((x): Booked => ({ id: x.id, kind: "purchase", number: x.purchase_number, date: x.purchase_date, amount: sen(x.total), label: [x.suppliers?.name, x.supplier_invoice_number].filter(Boolean).join(" · ") || "Purchase", hasFile: filed.has(x.id) })),
  ];

  const payments: Payment[] = out.map((x) => {
    const base = { ...line(x), amount: sen(x.debit) };
    if (x.reconciliation_status === "unmatched") return { ...base, state: "unmatched" };
    const from = matches.filter((m) => m.bank_transaction_id === x.id).map((m) => entries.find((e) => e.id === m.journal_entry_lines?.journal_entry_id));
    if (from.every((e) => !e || NO_PAPER.includes(e.source_type))) return { ...base, state: "statement" };
    const need = from.filter((e) => e && !NO_PAPER.includes(e.source_type)).flatMap((e) => (refsOf(e).length ? refsOf(e) : [""]));
    const lacking = need.find((id) => !filed.has(id));
    if (lacking === undefined) return { ...base, state: "proof" };
    const b = booked.find((r) => r.id === lacking), asset = from.find((e) => e?.source_type === "asset" && e.source_id === lacking);
    return { ...base, state: "missing", attach: b ? { type: b.kind === "expense" ? "receipt" : "supplier_invoice", reference: b.kind, id: b.id, label: b.number } : asset ? { type: "receipt", reference: "asset", id: lacking, label: "asset" } : undefined };
  });

  return {
    payments,
    booked,
    bank: lines.filter((x) => x.reconciliation_status === "unmatched").map(line),
    entries: open.map((o): OpenEntry => ({ lineId: o.journal_line_id, amount: sen(o.amount), date: o.transaction_date, refs: [...refsOf(entries.find((e) => e.id === o.journal_entry_id)), entries.find((e) => e.id === o.journal_entry_id)?.source_id].filter(Boolean) as string[] })),
  };
}
