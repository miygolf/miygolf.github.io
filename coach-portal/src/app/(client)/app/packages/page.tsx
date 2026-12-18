import type { Metadata } from "next";
import Link from "next/link";
import { Ledger, type LedgerRow } from "@/components/packages/ledger";
import { PackageSummary, packageState, type SoldPackage } from "@/components/packages/package-summary";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { requireActiveClient } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My packages" };

export default async function MyPackagesPage() {
  const me = await requireActiveClient();
  const supabase = await createClient();
  const [pk, ledger] = await Promise.all([
    supabase.from("client_packages").select("id, name, status, total_credits, reserved_credits, used_credits, purchased_at, expires_at").eq("client_id", me.id).order("purchased_at", { ascending: false }),
    supabase.from("credit_transactions").select("id, client_package_id, type, delta_total, delta_reserved, delta_used, available_after, note, created_at").eq("client_id", me.id).order("created_at", { ascending: false }).limit(300),
  ]);
  const packages = (pk.data ?? []) as SoldPackage[];
  const txns = (ledger.data ?? []) as (LedgerRow & { client_package_id: string })[];
  const active = packages.filter((p) => packageState(p) === "active");

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">My packages</h1>
        <p className="mt-1 text-muted-foreground">Your lesson credits. A credit is held when a lesson is booked and used once it takes place.</p>
      </div>
      {(pk.error || ledger.error) && <Alert variant="error">We could not load your packages. Refresh the page to try again.</Alert>}
      {packages.length === 0 ? (
        <EmptyState title="You have no packages yet">Ask Coach Iqbal about lesson packages. You can still book and pay per lesson.</EmptyState>
      ) : (
        <div className="space-y-4">
          {packages.map((p) => (
            <Card key={p.id}>
              <CardContent className="space-y-4 p-5 pt-5">
                <PackageSummary p={p} />
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary">Credit history</summary>
                  <div className="mt-2"><Ledger rows={txns.filter((t) => t.client_package_id === p.id)} /></div>
                </details>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {active.length > 0 && <Button asChild><Link href="/app/bookings/new">Book a lesson</Link></Button>}
    </div>
  );
}
