import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Film, Plus } from "lucide-react";
import { RemoveAssignmentButton } from "@/components/drills/remove-assignment-button";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireCoach } from "@/lib/auth/session";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Drills" };
const PAGE = 20;
const TABS = [{ key: "library", label: "Library" }, { key: "assigned", label: "To do" }, { key: "done", label: "Completed" }, { key: "archived", label: "Archived" }] as const;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function CoachDrillsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === first(sp.tab))?.key ?? "library";
  const pn = Number.parseInt(first(sp.page) ?? "1", 10);
  const page = Number.isFinite(pn) && pn >= 1 && pn <= 1000 ? pn : 1;
  const range: [number, number] = [(page - 1) * PAGE, page * PAGE - 1];
  const supabase = await createClient();

  let body: React.ReactNode;
  let total = 0;
  if (tab === "library" || tab === "archived") {
    const { data, count, error } = await supabase.from("drills").select("id, title, description, repetitions, duration_minutes, video_path, client_drills(count)", { count: "exact" })
      .eq("active", tab === "library").order("title").range(...range);
    total = count ?? 0;
    const rows = (data ?? []) as unknown as { id: string; title: string; description: string | null; repetitions: number | null; duration_minutes: number | null; video_path: string | null; client_drills: { count: number }[] | null }[];
    body = error ? <Alert variant="error">We could not load drills. Refresh the page to try again.</Alert> : rows.length === 0 ? (
      <EmptyState title={tab === "library" ? "No drills yet" : "Nothing archived"}>{tab === "library" ? "Create your first drill, then assign it to a client." : undefined}</EmptyState>
    ) : (
      <Card className="overflow-hidden">
        <ul className="divide-y">
          {rows.map((d) => (
            <li key={d.id}>
              <Link href={`/coach/drills/${d.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-muted/60 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{d.title}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {[d.repetitions ? `${d.repetitions} reps` : null, d.duration_minutes ? `${d.duration_minutes} min` : null, `assigned ${d.client_drills?.[0]?.count ?? 0}×`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {d.video_path && <Film className="size-4 shrink-0 text-muted-foreground" aria-label="Has a demo video" />}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    );
  } else {
    const { data, count, error } = await supabase.from("client_drills")
      .select("id, status, due_date, assigned_at, completed_at, client_feedback, coach_note, client_id, client:profiles!client_drills_client_id_fkey(full_name), drills(id, title)", { count: "exact" })
      .eq("status", tab === "assigned" ? "assigned" : "completed")
      .order(tab === "assigned" ? "due_date" : "completed_at", { ascending: tab === "assigned", nullsFirst: false }).range(...range);
    total = count ?? 0;
    type Row = { id: string; status: string; due_date: string | null; assigned_at: string; completed_at: string | null; client_feedback: string | null; coach_note: string | null; client_id: string; client: { full_name: string } | { full_name: string }[] | null; drills: { id: string; title: string } | { id: string; title: string }[] | null };
    const rows = (data ?? []) as unknown as Row[];
    body = error ? <Alert variant="error">We could not load assignments. Refresh the page to try again.</Alert> : rows.length === 0 ? (
      <EmptyState title={tab === "assigned" ? "Nothing waiting on clients" : "No completed drills yet"}>{tab === "assigned" ? "Assign a drill from its page or from a client." : undefined}</EmptyState>
    ) : (
      <Card className="overflow-hidden">
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
              <div className="min-w-0 flex-1">
                <p className="font-medium"><Link href={`/coach/clients/${r.client_id}`} className="hover:underline">{one(r.client)?.full_name ?? "Client"}</Link> <span className="font-normal text-muted-foreground">· {one(r.drills)?.title}</span></p>
                <p className="text-sm text-muted-foreground">
                  {r.status === "completed" ? `Done ${formatDateTime(r.completed_at!)}` : r.due_date ? `Due ${formatDate(r.due_date)}` : `Assigned ${formatDate(r.assigned_at)}`}
                </p>
                {r.client_feedback && <p className="mt-1 whitespace-pre-wrap text-sm">&ldquo;{r.client_feedback}&rdquo;</p>}
              </div>
              <StatusBadge status={r.status} />
              {r.status === "assigned" && <RemoveAssignmentButton id={r.id} />}
            </li>
          ))}
        </ul>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Drills</h1>
          <p className="mt-1 text-muted-foreground">Your library of practice drills, and what clients have been given.</p>
        </div>
        <Button asChild><Link href="/coach/drills/new"><Plus aria-hidden /> New drill</Link></Button>
      </div>
      <nav aria-label="Drill filters" className="-mx-1 flex gap-1 overflow-x-auto px-1">
        {TABS.map((t) => (
          <Link key={t.key} href={`/coach/drills?tab=${t.key}`} aria-current={t.key === tab ? "page" : undefined}
            className={cn("inline-flex min-h-11 shrink-0 items-center rounded-lg border px-4 text-sm font-medium", t.key === tab ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}>{t.label}</Link>
        ))}
      </nav>
      {body}
      <Pager page={page} pageSize={PAGE} total={total} hrefFor={(n) => `/coach/drills?tab=${tab}&page=${n}`} />
    </div>
  );
}
