import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AssignForm } from "@/components/packages/assign-form";
import { CatalogueManager } from "@/components/packages/catalogue-manager";
import { PackageSummary, packageState, type SoldPackage } from "@/components/packages/package-summary";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { requireCoach } from "@/lib/auth/session";
import { formatMYR } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Packages" };
const sen = (n: number) => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function CoachPackagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  const raw = (await searchParams).client;
  const preClient = typeof raw === "string" && /^[0-9a-f-]{36}$/i.test(raw) ? raw : undefined;
  const supabase = await createClient();
  const [catalogue, sold, clients] = await Promise.all([
    supabase.from("packages").select("id, name, description, price_sen, total_credits, validity_days, active").order("created_at"),
    supabase.from("client_packages").select("id, name, status, total_credits, reserved_credits, used_credits, purchased_at, expires_at, client:profiles!client_packages_client_id_fkey(full_name)").order("purchased_at", { ascending: false }).limit(100),
    supabase.from("profiles").select("id, full_name").eq("role", "client").eq("status", "active").order("full_name").limit(500),
  ]);
  const failed = [catalogue, sold, clients].some((r) => r.error);
  const cat = (catalogue.data ?? []) as { id: string; name: string; description: string | null; price_sen: number; total_credits: number; validity_days: number; active: boolean }[];
  type Sold = SoldPackage & { client: { full_name: string } | { full_name: string }[] | null };
  const soldRows = (sold.data ?? []) as Sold[];
  const live = soldRows.filter((p) => packageState(p) === "active");
  const history = soldRows.filter((p) => packageState(p) !== "active");

  const list = (rows: Sold[]) => (
    <ul className="divide-y rounded-xl border bg-card">
      {rows.map((p) => (
        <li key={p.id}>
          <Link href={`/coach/packages/${p.id}`} className="flex items-center gap-3 px-4 py-4 hover:bg-muted/60 sm:px-5">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="truncate text-sm text-muted-foreground">{one(p.client)?.full_name ?? "Client"}</p>
              <PackageSummary p={p} />
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Packages</h1>
        <p className="mt-1 text-muted-foreground">What you sell, and the lesson credits your clients hold.</p>
      </div>
      {failed && <Alert variant="error">Some data could not be loaded. Refresh the page to try again.</Alert>}

      <Card>
        <CardHeader><CardTitle>Assign a package to a client</CardTitle><CardDescription>Use this once a client has agreed to buy a package.</CardDescription></CardHeader>
        <CardContent><AssignForm clients={((clients.data ?? []) as { id: string; full_name: string }[]).map((c) => ({ id: c.id, name: c.full_name }))} packages={cat.filter((p) => p.active).map((p) => ({ id: p.id, label: `${p.name} · ${p.total_credits} lessons · ${formatMYR(p.price_sen)}` }))} defaultClientId={preClient} /></CardContent>
      </Card>

      <section aria-labelledby="live" className="space-y-3">
        <h2 id="live" className="text-lg font-semibold">Active client packages</h2>
        {live.length === 0 ? <EmptyState title="No active packages">Assign one above and it will appear here.</EmptyState> : list(live)}
      </section>
      {history.length > 0 && (<section aria-labelledby="hist" className="space-y-3"><h2 id="hist" className="text-lg font-semibold">Used up, expired and cancelled</h2>{list(history)}</section>)}

      <Card>
        <CardHeader><CardTitle>Package catalogue</CardTitle><CardDescription>Editing a package never changes ones already sold.</CardDescription></CardHeader>
        <CardContent><CatalogueManager packages={cat.map((p) => ({ id: p.id, name: p.name, description: p.description ?? "", priceText: sen(p.price_sen), priceLabel: formatMYR(p.price_sen), totalCredits: p.total_credits, validityDays: p.validity_days, active: p.active }))} /></CardContent>
      </Card>
    </div>
  );
}
