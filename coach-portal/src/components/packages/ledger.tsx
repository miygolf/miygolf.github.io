import { formatDateTime } from "@/lib/datetime";

export interface LedgerRow { id: string; type: string; delta_total: number; delta_reserved: number; delta_used: number; available_after: number; note: string | null; created_at: string }

const LABEL: Record<string, string> = { grant: "Credits added", reserve: "Held for a lesson", release: "Hold released", consume: "Lesson used", adjust: "Adjusted by coach" };

/** Append-only credit history: every change to a package's credits, with the balance after it. */
export function Ledger({ rows }: { rows: LedgerRow[] }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No credit history yet.</p>;
  return (
    <ul className="divide-y rounded-lg border" aria-label="Credit history">
      {rows.map((r) => {
        const change = r.delta_total - r.delta_reserved - r.delta_used; // effect on credits that can still be booked
        return (
          <li key={r.id} className="flex items-start gap-3 px-4 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{LABEL[r.type] ?? r.type}</p>
              <p className="text-xs text-muted-foreground">{formatDateTime(r.created_at)}{r.note ? ` · ${r.note}` : ""}</p>
            </div>
            <div className="text-right">
              <p className="font-semibold tabular-nums">{change > 0 ? `+${change}` : change < 0 ? `−${Math.abs(change)}` : r.type === "consume" ? "used" : "0"}</p>
              <p className="text-xs text-muted-foreground tabular-nums">{r.available_after} left</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
