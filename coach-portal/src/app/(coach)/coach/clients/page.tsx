import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, UserPlus } from "lucide-react";
import { ClientFilters } from "@/components/clients/client-filters";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { StatusBadge } from "@/components/ui/status-badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import { requireCoach } from "@/lib/auth/session";
import { LEVEL_LABEL } from "@/lib/clients/schemas";
import { buildSearchFilter, PAGE_SIZE, parseListParams, toQueryString } from "@/lib/clients/search";
import { formatDate } from "@/lib/datetime";
import { signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import type { ClientRow } from "@/types/rows";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  const params = parseListParams(await searchParams);
  const supabase = await createClient();

  let query = supabase
    .from("profiles")
    .select("id, full_name, email, phone, status, experience_level, handicap, avatar_path, created_at", { count: "exact" })
    .eq("role", "client")
    .order("full_name", { ascending: true })
    .range((params.page - 1) * PAGE_SIZE, params.page * PAGE_SIZE - 1);
  const filter = buildSearchFilter(params.q);
  if (filter) query = query.or(filter);
  if (params.status !== "all") query = query.eq("status", params.status);
  if (params.level !== "all") query = query.eq("experience_level", params.level);

  const { data, count, error } = await query;
  const clients = (data ?? []) as Pick<ClientRow, "id" | "full_name" | "email" | "phone" | "status" | "experience_level" | "handicap" | "avatar_path" | "created_at">[];
  const avatars = await signedUrls(supabase, "avatars", clients.map((c) => c.avatar_path));
  const filtered = Boolean(params.q || params.status !== "all" || params.level !== "all");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Clients</h1>
          <p className="mt-1 text-muted-foreground">{error ? "—" : `${count ?? 0} ${filtered ? "matching" : "in total"}`}</p>
        </div>
        <Button asChild><Link href="/coach/clients/new"><UserPlus aria-hidden /> New client</Link></Button>
      </div>

      <ClientFilters params={params} />

      {error ? (
        <Alert variant="error">We could not load your clients. Refresh the page to try again.</Alert>
      ) : clients.length === 0 ? (
        <EmptyState title={filtered ? "No clients match" : "No clients yet"}>
          {filtered ? "Try a different search or clear the filters." : "Create a client account, or approve a registration from your dashboard."}
        </EmptyState>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y">
            {clients.map((c) => (
              <li key={c.id}>
                <Link href={`/coach/clients/${c.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 sm:px-5">
                  <UserAvatar name={c.full_name} url={avatars.get(c.avatar_path ?? "")} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="truncate font-medium">{c.full_name}</span>
                      {c.status !== "active" && <StatusBadge status={c.status} />}
                    </div>
                    <p className="truncate text-sm text-muted-foreground">{c.email}{c.phone ? ` · ${c.phone}` : ""}</p>
                  </div>
                  <div className="hidden text-right text-sm sm:block">
                    <p>{c.experience_level ? LEVEL_LABEL[c.experience_level] : <span className="text-muted-foreground">—</span>}</p>
                    <p className="text-xs text-muted-foreground">{c.handicap !== null ? `HCP ${c.handicap}` : `Joined ${formatDate(c.created_at)}`}</p>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pager page={params.page} pageSize={PAGE_SIZE} total={count ?? 0} hrefFor={(page) => `/coach/clients${toQueryString({ ...params, page })}`} />
    </div>
  );
}
