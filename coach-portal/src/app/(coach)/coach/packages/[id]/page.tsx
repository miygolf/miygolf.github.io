import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { z } from "zod";
import { Ledger, type LedgerRow } from "@/components/packages/ledger";
import { PackageActions } from "@/components/packages/package-actions";
import { PackageSummary, type SoldPackage } from "@/components/packages/package-summary";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireCoach } from "@/lib/auth/session";
import { formatDate } from "@/lib/datetime";
import { formatMYR } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Package" };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function PackageDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCoach();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data: pkg } = await supabase.from("client_packages")
    .select("id, client_id, name, status, price_sen, total_credits, reserved_credits, used_credits, purchased_at, expires_at, cancelled_reason, client:profiles!client_packages_client_id_fkey(full_name)")
    .eq("id", id).maybeSingle();
  if (!pkg) notFound();
  const p = pkg as unknown as SoldPackage & { client_id: string; price_sen: number; cancelled_reason: string | null; client: { full_name: string } | { full_name: string }[] | null };
  const [ledger, payments] = await Promise.all([
    supabase.from("credit_transactions").select("id, type, delta_total, delta_reserved, delta_used, available_after, note, created_at").eq("client_package_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("payments").select("id, amount_sen, paid_sen, status, paid_at").eq("client_package_id", id).order("created_at", { ascending: false }),
  ]);
  const pay = (payments.data ?? []) as { id: string; amount_sen: number; paid_sen: number; status: string; paid_at: string | null }[];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/coach/packages" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> Packages</Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{p.name}</h1>
        <p className="mt-1 text-muted-foreground"><Link href={`/coach/clients/${p.client_id}`} className="font-medium text-primary hover:underline">{one(p.client)?.full_name ?? "Client"}</Link> · sold for {formatMYR(p.price_sen)}</p>
      </div>
      <Card>
        <CardContent className="space-y-4 p-5 pt-5">
          <PackageSummary p={p} />
          {p.cancelled_reason && <p className="text-sm text-muted-foreground">Cancelled: {p.cancelled_reason}</p>}
          <PackageActions id={p.id} clientId={p.client_id} active={p.status === "active"} priceSen={p.price_sen} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Payments for this package</CardTitle><CardDescription>Entered by hand on the Payments page.</CardDescription></CardHeader>
        <CardContent>
          {pay.length === 0 ? <p className="text-sm text-muted-foreground">No payment is linked to this package yet.</p> : (
            <ul className="divide-y">{pay.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span>{formatMYR(x.paid_sen)} of {formatMYR(x.amount_sen)}{x.paid_at ? ` · ${formatDate(x.paid_at)}` : ""}</span><StatusBadge status={x.status} /></li>
            ))}</ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Credit ledger</CardTitle><CardDescription>Every change, newest first. It cannot be edited or deleted.</CardDescription></CardHeader>
        <CardContent><Ledger rows={(ledger.data ?? []) as LedgerRow[]} /></CardContent>
      </Card>
    </div>
  );
}
