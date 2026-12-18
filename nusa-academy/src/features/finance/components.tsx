import Link from "next/link";
import { FileText, Paperclip } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, formatDate, formatDateTime, formatMYR } from "@/lib/utils";
import { LEDGER_LABEL, PAYMENT_STATUS, PURCHASE_STATUS } from "./constants";
import type { PaymentRow, PurchaseWithBalance } from "./queries";
import { personName } from "./queries";

export function PurchaseBadge({ p }: { p: { status: string; expires_at: string | null } }) {
  const expired = p.status === "active" && p.expires_at && Date.parse(p.expires_at) < Date.now();
  const s = expired ? PURCHASE_STATUS.expired! : (PURCHASE_STATUS[p.status] ?? { label: p.status, tone: "neutral" as const });
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function PaymentBadge({ status }: { status: string }) {
  const s = PAYMENT_STATUS[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** What a payment is for, in a few words. */
export function paymentFor(p: PaymentRow) {
  if (p.package_purchases) return p.package_purchases.package_name;
  if (p.bookings)
    return `${p.bookings.late_fee_percent ? "Late cancellation fee · " : ""}${p.bookings.programmes?.name ?? "Lesson"} · ${formatDateTime(p.bookings.starts_at)}`;
  return "Payment";
}

export function CreditsMeter({ left, total, used, booked }: { left: number; total: number; used?: number; booked?: number }) {
  const pct = (n: number) => (total > 0 ? Math.max(0, Math.min(100, (n / total) * 100)) : 0);
  const taken = Math.max(0, used ?? 0);
  const upcoming = Math.max(0, Math.min(booked ?? 0, left));
  const free = Math.max(0, left - upcoming);
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-2xl font-semibold tabular-nums">{left}</span>
        <span className="text-slate">of {total} lessons left</span>
      </div>
      <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-mist" aria-hidden="true">
        <div className={cn("h-full", free <= 1 ? "bg-warning" : "bg-ink")} style={{ width: `${pct(free)}%` }} />
        <div className="h-full bg-silver" style={{ width: `${pct(upcoming)}%` }} />
      </div>
      {used !== undefined && (
        <p className="mt-2 text-sm text-slate">
          <span className="font-medium text-ink">{taken}</span> taken
          {booked !== undefined && booked > 0 && (
            <>
              {" · "}
              <span className="font-medium text-ink">{upcoming}</span> booked
            </>
          )}
          {" · "}
          <span className="font-medium text-ink">{free}</span> free to book
        </p>
      )}
    </div>
  );
}

export function PurchaseSummary({ p, showStudent }: { p: PurchaseWithBalance & { students?: { first_name: string; last_name: string } | null }; showStudent?: string }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{p.package_name}</p>
          <p className="text-sm text-slate">
            {showStudent && <>{showStudent} · </>}
            {formatMYR(p.price_myr)}
            {p.expires_at && p.status !== "pending_payment" && <> · last day {formatDate(new Date(Date.parse(p.expires_at) - 1))}</>}
          </p>
        </div>
        <PurchaseBadge p={p} />
      </div>
      {p.status !== "pending_payment" && p.status !== "cancelled" && <CreditsMeter left={p.credits_left} total={p.credits_total} used={p.credits_used} booked={p.credits_booked} />}
      {(p.due > 0 || p.pending > 0) && p.status !== "cancelled" && p.status !== "refunded" && (
        <p className="text-sm">
          {p.due > 0 && (
            <span className="font-medium text-warning">
              {formatMYR(p.due)} to pay
            </span>
          )}
          {p.due > 0 && p.pending > 0 && " · "}
          {p.pending > 0 && <span className="text-slate">{formatMYR(p.pending)} waiting for verification</span>}
        </p>
      )}
    </div>
  );
}

export function LedgerList({ rows }: { rows: PurchaseWithBalance["ledger"] }) {
  if (rows.length === 0) return <p className="text-sm text-slate">No credit movements yet.</p>;
  return (
    <ul className="divide-y divide-mist text-sm">
      {rows.map((l) => (
        <li key={l.id} className="flex items-start gap-3 py-2">
          <span className={cn("w-10 shrink-0 text-right font-semibold tabular-nums", l.credits > 0 ? "text-success" : "text-ink")}>
            {l.credits > 0 ? `+${l.credits}` : l.credits}
          </span>
          <div className="min-w-0 flex-1">
            <p>{LEDGER_LABEL[l.entry_type] ?? l.entry_type}{l.reason && <span className="text-slate"> · {l.reason}</span>}</p>
            <p className="text-xs text-slate">{formatDateTime(l.created_at)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Payment rows for the payer or staff. `href` links each row to its detail page (staff). */
export function PaymentList({ rows, href, showStudent }: { rows: PaymentRow[]; href?: (id: string) => string; showStudent?: boolean }) {
  return (
    <ul className="divide-y divide-mist">
      {rows.map((p) => {
        const refunded = p.refunds.filter((r) => r.status === "processed").reduce((s, r) => s + Number(r.amount_myr), 0);
        const body = (
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {formatMYR(p.amount_myr)} · {paymentFor(p)}
              </p>
              <p className="text-xs text-slate">
                {showStudent && <>{personName(p.students)} · </>}
                {p.payment_methods?.name}
                {p.reference && <> · ref {p.reference}</>} · sent {formatDateTime(p.created_at)}
                {p.receipt_path && <Paperclip className="ml-1 inline h-3 w-3" aria-label="receipt attached" />}
              </p>
              {p.status === "rejected" && p.rejection_reason && <p className="mt-1 text-sm text-danger">Reason: {p.rejection_reason}</p>}
              {refunded > 0 && <p className="mt-1 text-sm text-info">{formatMYR(refunded)} refunded</p>}
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <PaymentBadge status={p.status} />
              {p.receipt_number && !href && (
                <a href={`/receipts/${p.id}`} className="inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline" target="_blank" rel="noopener">
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Receipt {p.receipt_number}
                </a>
              )}
            </div>
          </div>
        );
        return (
          <li key={p.id}>
            {href ? (
              <Link href={href(p.id)} className="block px-5 py-3.5 hover:bg-paper/60">
                {body}
              </Link>
            ) : (
              <div className="px-5 py-3.5">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function MonthNav({ month, href, label }: { month: string; href: (ym: string) => string; label: string }) {
  const [y, m] = month.split("-").map(Number);
  const prev = new Date(Date.UTC(y!, m! - 2, 1));
  const next = new Date(Date.UTC(y!, m!, 1));
  const ym = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  return (
    <div className="mb-6 flex items-center gap-2">
      <Link href={href(ym(prev))} className="rounded-xl border border-mist bg-white px-3 py-2 text-sm hover:border-silver" aria-label="Previous month">
        ←
      </Link>
      <p className="min-w-40 text-center font-medium">{label}</p>
      <Link href={href(ym(next))} className="rounded-xl border border-mist bg-white px-3 py-2 text-sm hover:border-silver" aria-label="Next month">
        →
      </Link>
    </div>
  );
}
