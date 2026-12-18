import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/datetime";
import { availableCredits } from "@/lib/money";

export interface SoldPackage { id: string; name: string; status: string; total_credits: number; reserved_credits: number; used_credits: number; purchased_at: string; expires_at: string | null }

export function packageState(p: SoldPackage, now = new Date()): "active" | "expired" | "cancelled" | "used_up" {
  if (p.status === "cancelled") return "cancelled";
  if (p.expires_at && new Date(p.expires_at) <= now) return "expired";
  if (availableCredits(p) === 0 && p.reserved_credits === 0) return "used_up";
  return "active";
}
const STATE_LABEL = { active: "Active", expired: "Expired", cancelled: "Cancelled", used_up: "All used" } as const;

/** Credit bar + counts for one sold package. */
export function PackageSummary({ p }: { p: SoldPackage }) {
  const state = packageState(p);
  const avail = availableCredits(p);
  const pct = (n: number) => (p.total_credits > 0 ? Math.min(100, (n / p.total_credits) * 100) : 0);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{p.name}</p>
        <Badge variant={state === "active" ? "success" : "neutral"}>{STATE_LABEL[state]}</Badge>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${p.used_credits} used, ${p.reserved_credits} booked, ${avail} available of ${p.total_credits}`}>
        <div className="bg-primary" style={{ width: `${pct(p.used_credits)}%` }} />
        <div className="bg-accent" style={{ width: `${pct(p.reserved_credits)}%` }} />
      </div>
      <p className="text-sm text-muted-foreground tabular-nums"><span className="font-semibold text-foreground">{avail}</span> {state === "active" ? "available" : "unused (cannot be booked)"} · {p.reserved_credits} booked · {p.used_credits} used · {p.total_credits} total</p>
      <p className="text-xs text-muted-foreground">Bought {formatDate(p.purchased_at)}{p.expires_at ? ` · ${new Date(p.expires_at) <= new Date() ? "expired" : "expires"} ${formatDate(p.expires_at)}` : ""}</p>
    </div>
  );
}
