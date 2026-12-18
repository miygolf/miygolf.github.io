import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate } from "@/lib/datetime";
import { formatMYR } from "@/lib/money";
import { METHOD_LABEL } from "@/lib/packages/schemas";
import type { PaymentMethod } from "@/lib/domain";

export interface PaymentRow {
  id: string; amount_sen: number; paid_sen: number; status: string; method: PaymentMethod; reference: string | null; paid_at: string | null;
  notes: string | null; created_at: string; client_package_id: string | null; client?: { full_name: string } | { full_name: string }[] | null;
}

/** One payment record. `coachLink` adds the client name and a link to the package (coach view). */
export function PaymentCard({ p, coachView, children }: { p: PaymentRow; coachView?: boolean; children?: React.ReactNode }) {
  const outstanding = p.status === "refunded" ? 0 : p.amount_sen - p.paid_sen;
  const name = Array.isArray(p.client) ? p.client[0]?.full_name : p.client?.full_name;
  return (
    <article className="space-y-2 rounded-xl border bg-card p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {coachView && <p className="truncate font-semibold">{name ?? "Client"}</p>}
          <p className={coachView ? "text-sm text-muted-foreground" : "font-semibold"}>{METHOD_LABEL[p.method]}{p.reference ? ` · ${p.reference}` : ""}</p>
        </div>
        <StatusBadge status={p.status} />
      </div>
      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div><dt className="text-xs text-muted-foreground">Due</dt><dd className="font-semibold tabular-nums">{formatMYR(p.amount_sen)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{p.status === "refunded" ? "Was received" : "Received"}</dt><dd className="font-semibold tabular-nums">{formatMYR(p.paid_sen)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Outstanding</dt><dd className={outstanding > 0 ? "font-semibold tabular-nums text-warning" : "font-semibold tabular-nums"}>{formatMYR(outstanding)}</dd></div>
      </dl>
      <p className="text-xs text-muted-foreground">
        {p.paid_at ? `Received ${formatDate(p.paid_at)}` : `Recorded ${formatDate(p.created_at)}`}
        {coachView && p.client_package_id && <> · <Link href={`/coach/packages/${p.client_package_id}`} className="font-medium text-primary hover:underline">Package</Link></>}
      </p>
      {p.notes && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{p.notes}</p>}
      {children && <div className="flex flex-wrap gap-2 border-t pt-3">{children}</div>}
    </article>
  );
}
