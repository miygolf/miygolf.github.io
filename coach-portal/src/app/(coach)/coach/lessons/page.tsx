import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Film, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireCoach } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Lessons" };
const PAGE = 20;
const TABS = [{ key: "drafts", label: "Needs report" }, { key: "published", label: "Published" }, { key: "all", label: "All" }] as const;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function CoachLessonsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === first(sp.tab))?.key ?? "drafts";
  const pn = Number.parseInt(first(sp.page) ?? "1", 10);
  const page = Number.isFinite(pn) && pn >= 1 && pn <= 1000 ? pn : 1;
  const supabase = await createClient();
  let q = supabase.from("lessons")
    .select("id, lesson_at, published_at, client_id, client:profiles!lessons_client_id_fkey(full_name), locations(name), lesson_media(count)", { count: "exact" })
    .order("lesson_at", { ascending: false });
  if (tab === "drafts") q = q.is("published_at", null);
  else if (tab === "published") q = q.not("published_at", "is", null);
  const { data, count, error } = await q.range((page - 1) * PAGE, page * PAGE - 1);
  type Row = { id: string; lesson_at: string; published_at: string | null; client_id: string; client: { full_name: string } | { full_name: string }[] | null; locations: { name: string } | { name: string }[] | null; lesson_media: { count: number }[] | null };
  const rows = (data ?? []) as unknown as Row[];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Lessons</h1>
          <p className="mt-1 text-muted-foreground">Write the report, add swing videos, then publish to the client.</p>
        </div>
        <Button asChild variant="outline"><Link href="/coach/lessons/new"><Plus aria-hidden /> Lesson record</Link></Button>
      </div>
      <nav aria-label="Lesson filters" className="-mx-1 flex gap-1 overflow-x-auto px-1">
        {TABS.map((t) => (
          <Link key={t.key} href={`/coach/lessons?tab=${t.key}`} aria-current={t.key === tab ? "page" : undefined}
            className={cn("inline-flex min-h-11 shrink-0 items-center rounded-lg border px-4 text-sm font-medium", t.key === tab ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}>{t.label}</Link>
        ))}
      </nav>
      {error ? <Alert variant="error">We could not load lessons. Refresh the page to try again.</Alert> : rows.length === 0 ? (
        <EmptyState title={tab === "drafts" ? "No reports waiting" : "No lessons here"}>{tab === "drafts" ? "When you mark a booking as completed, its report appears here." : undefined}</EmptyState>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y">
            {rows.map((l) => (
              <li key={l.id}>
                <Link href={`/coach/lessons/${l.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-muted/60 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{one(l.client)?.full_name ?? "Client"}</p>
                    <p className="truncate text-sm text-muted-foreground">{formatDateTime(l.lesson_at)}{one(l.locations) ? ` · ${one(l.locations)!.name}` : ""}</p>
                  </div>
                  {(l.lesson_media?.[0]?.count ?? 0) > 0 && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Film className="size-3.5" aria-hidden />{l.lesson_media?.[0]?.count}</span>}
                  <StatusBadge status={l.published_at ? "published" : "draft"} />
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pager page={page} pageSize={PAGE} total={count ?? 0} hrefFor={(n) => `/coach/lessons?tab=${tab}&page=${n}`} />
    </div>
  );
}
