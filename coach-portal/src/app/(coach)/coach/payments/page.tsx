import type { Metadata } from "next";
import Link from "next/link";
import { PaymentActions } from "@/components/packages/payment-actions";
import { PaymentCard, type PaymentRow } from "@/components/packages/payment-card";
import { PaymentForm } from "@/components/packages/payment-form";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { requireCoach } from "@/lib/auth/session";
import { localMonthStart } from "@/lib/datetime";
import { formatMYR } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Payments" };
const PAGE = 20;
const TABS = [{ key: "all", label: "All" }, { key: "unpaid", label: "Outstanding" }, { key: "paid", label: "Paid" }, { key: "refunded", label: "Refunded" }] as const;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const uuid = (v: string | undefined) => (v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : undefined);

export default async function CoachPaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === first(sp.tab))?.key ?? "all";
  const pn = Number.parseInt(first(sp.page) ?? "1", 10);
  const page = Number.isFinite(pn) && pn >= 1 && pn <= 1000 ? pn : 1;
  const amount = /^\d{1,9}(\.\d{1,2})?$/.test(first(sp.amount) ?? "") ? first(sp.amount) : undefined;
  const defaults = { clientId: uuid(first(sp.client)), clientPackageId: uuid(first(sp.package)), bookingId: uuid(first(sp.booking)), amount };

  const supabase = await createClient();
  let q = supabase.from("payments")
    .select("id, amount_sen, paid_sen, status, method, reference, paid_at, notes, created_at, client_package_id, client:profiles!payments_client_id_fkey(full_name)", { count: "exact" })
    .order("created_at", { ascending: false });
  if (tab === "unpaid") q = q.in("status", ["pending", "partially_paid"]);
  else if (tab === "paid") q = q.eq("status", "paid");
  else if (tab === "refunded") q = q.eq("status", "refunded");
  const monthStart = localMonthStart();
  const [list, month, open, clients] = await Promise.all([
    q.range((page - 1) * PAGE, page * PAGE - 1),
    supabase.from("payments").select("paid_sen").gte("paid_at", monthStart).neq("status", "refunded"),
    supabase.from("payments").select("amount_sen, paid_sen").in("status", ["pending", "partially_paid"]),
    supabase.from("profiles").select("id, full_name").eq("role", "client").order("full_name").limit(500),
  ]);
  const failed = [list, month, open, clients].some((r) => r.error);
  const received = ((month.data ?? []) as { paid_sen: number }[]).reduce((s, r) => s + r.paid_sen, 0);
  const outstanding = ((open.data ?? []) as { amount_sen: number; paid_sen: number }[]).reduce((s, r) => s + (r.amount_sen - r.paid_sen), 0);
  const rows = (list.data ?? []) as unknown as PaymentRow[];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Payments</h1>
        <p className="mt-1 text-muted-foreground">Manual records of money you have received. Nothing here is checked against a bank.</p>
      </div>
      {failed && <Alert variant="error">Some payment data could not be loaded. Refresh the page to try again.</Alert>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Card><CardContent className="p-5 pt-5"><p className="text-sm text-muted-foreground">Received this month</p><p className="mt-1 text-2xl font-semibold tabular-nums">{formatMYR(received)}</p></CardContent></Card>
        <Card><CardContent className="p-5 pt-5"><p className="text-sm text-muted-foreground">Still outstanding</p><p className="mt-1 text-2xl font-semibold tabular-nums">{formatMYR(outstanding)}</p></CardContent></Card>
      </div>

      <Card id="record">
        <CardHeader><CardTitle>Record a payment</CardTitle><CardDescription>Enter what is due and how much you have received so far. You can add the rest later.</CardDescription></CardHeader>
        <CardContent><PaymentForm clients={((clients.data ?? []) as { id: string; full_name: string }[]).map((c) => ({ id: c.id, name: c.full_name }))} defaults={defaults} /></CardContent>
      </Card>

      <section aria-labelledby="hist" className="space-y-4">
        <h2 id="hist" className="text-lg font-semibold">History</h2>
        <nav aria-label="Payment filters" className="-mx-1 flex gap-1 overflow-x-auto px-1">
          {TABS.map((t) => (
            <Link key={t.key} href={`/coach/payments?tab=${t.key}`} aria-current={t.key === tab ? "page" : undefined}
              className={cn("inline-flex min-h-11 shrink-0 items-center rounded-lg border px-4 text-sm font-medium", t.key === tab ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}>{t.label}</Link>
          ))}
        </nav>
        {rows.length === 0 ? <EmptyState title="No payments here" /> : (
          <div className="space-y-3">{rows.map((p) => (
            <PaymentCard key={p.id} p={p} coachView>
              <PaymentActions id={p.id} status={p.status} outstandingLabel={formatMYR(p.amount_sen - p.paid_sen)} hasReceived={p.paid_sen > 0} />
            </PaymentCard>
          ))}</div>
        )}
        <Pager page={page} pageSize={PAGE} total={list.count ?? 0} hrefFor={(n) => `/coach/payments?tab=${tab}&page=${n}`} />
      </section>
    </div>
  );
}
