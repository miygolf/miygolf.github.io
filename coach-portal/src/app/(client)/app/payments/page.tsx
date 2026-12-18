import type { Metadata } from "next";
import { PaymentCard, type PaymentRow } from "@/components/packages/payment-card";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { requireActiveClient } from "@/lib/auth/session";
import { formatMYR } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My payments" };
const PAGE = 20;

export default async function MyPaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireActiveClient();
  const raw = (await searchParams).page;
  const pn = Number.parseInt(String(Array.isArray(raw) ? raw[0] : raw ?? "1"), 10);
  const page = Number.isFinite(pn) && pn >= 1 && pn <= 1000 ? pn : 1;
  const supabase = await createClient();
  const [list, open] = await Promise.all([
    supabase.from("payments").select("id, amount_sen, paid_sen, status, method, reference, paid_at, notes, created_at, client_package_id", { count: "exact" }).eq("client_id", me.id).order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
    supabase.from("payments").select("amount_sen, paid_sen").eq("client_id", me.id).in("status", ["pending", "partially_paid"]),
  ]);
  const owing = ((open.data ?? []) as { amount_sen: number; paid_sen: number }[]).reduce((s, r) => s + (r.amount_sen - r.paid_sen), 0);
  const rows = (list.data ?? []) as unknown as PaymentRow[];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">My payments</h1>
        <p className="mt-1 text-muted-foreground">Payments your coach has recorded for you.</p>
      </div>
      {(list.error || open.error) && <Alert variant="error">We could not load your payments. Refresh the page to try again.</Alert>}
      <Card><CardContent className="p-5 pt-5"><p className="text-sm text-muted-foreground">Outstanding</p><p className="mt-1 text-2xl font-semibold tabular-nums">{formatMYR(owing)}</p></CardContent></Card>
      {rows.length === 0 ? <EmptyState title="No payments recorded yet" /> : <div className="space-y-3">{rows.map((p) => <PaymentCard key={p.id} p={p} />)}</div>}
      <Pager page={page} pageSize={PAGE} total={list.count ?? 0} hrefFor={(n) => `/app/payments?page=${n}`} />
      <p className="text-xs text-muted-foreground">These records are entered by your coach. This portal does not take payments or check them with a bank. If something looks wrong, tell your coach.</p>
    </div>
  );
}
