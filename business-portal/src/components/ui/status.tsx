import { Badge } from "@/components/ui/badge";
const GOOD = ["active", "completed", "paid", "approved", "posted", "available", "received", "matched", "reconciled", "invoiced", "accepted", "open", "in_use", "valid"];
const WAIT = ["pending", "partial", "unpaid", "scheduled", "ordered", "part_received", "order", "reserved", "under_inspection", "under_repair", "submitted", "unmatched"];
const BAD = ["rejected", "void", "no_show", "inactive", "expired", "written_off", "overdue", "low"];
const WORDS: Record<string, string> = { no_show: "No-show", partial: "Partly paid", part_paid: "Partly paid", part_received: "Part received", in_use: "In use", valid: "Validated by LHDN", submitted: "Submitted (not validated)", sale: "Sale", pending: "Pending" };
export const words = (s: string) => WORDS[s] ?? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
export function Status({ value, label }: { value: string; label?: string }) {
  return <Badge variant={GOOD.includes(value) ? "success" : WAIT.includes(value) ? "warning" : BAD.includes(value) ? "danger" : "neutral"}>{label ?? words(value)}</Badge>;
}
const ACT: Record<string, [string, string]> = { COACH: ["Coaching", "var(--c1)"], NEW: ["New", "var(--c2)"], PRE: ["Preloved", "var(--c3)"], GEN: ["Shared", "var(--c4)"] };
/** Every figure carries its business activity; the word is always there, the dot only helps. */
export function Activity({ code }: { code: string | null | undefined }) {
  const a = ACT[code ?? ""]; if (!a) return null;
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-muted-foreground"><span aria-hidden className="size-2 rounded-full" style={{ background: a[1] }} />{a[0]}</span>;
}
