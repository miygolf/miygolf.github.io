import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Film } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { requireActiveClient } from "@/lib/auth/session";
import { formatDate, localToday } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Practice" };
const PAGE = 15;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
type Row = { id: string; status: string; due_date: string | null; completed_at: string | null; coach_note: string | null; drills: { title: string; description: string | null; repetitions: number | null; duration_minutes: number | null; video_path: string | null } | { title: string; description: string | null; repetitions: number | null; duration_minutes: number | null; video_path: string | null }[] | null };
const SELECT = "id, status, due_date, completed_at, coach_note, drills(title, description, repetitions, duration_minutes, video_path)";

function DrillList({ rows, today }: { rows: Row[]; today: string }) {
  return (
    <Card className="overflow-hidden">
      <ul className="divide-y">
        {rows.map((r) => {
          const d = one(r.drills);
          const overdue = r.status === "assigned" && r.due_date !== null && r.due_date < today;
          return (
            <li key={r.id}>
              <Link href={`/app/practice/${r.id}`} className="flex items-center gap-3 px-4 py-4 hover:bg-muted/60 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{d?.title ?? "Drill"}</p>
                  <p className="text-sm text-muted-foreground">
                    {[d?.repetitions ? `${d.repetitions} reps` : null, d?.duration_minutes ? `${d.duration_minutes} min` : null,
                      r.status === "completed" ? `Done ${formatDate(r.completed_at!)}` : r.due_date ? `Due ${formatDate(r.due_date)}` : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {overdue && <Badge variant="warning">Overdue</Badge>}
                {d?.video_path && <Film className="size-4 shrink-0 text-muted-foreground" aria-label="Has a demo video" />}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export default async function PracticePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireActiveClient();
  const raw = (await searchParams).page;
  const pn = Number.parseInt(String(Array.isArray(raw) ? raw[0] : raw ?? "1"), 10);
  const page = Number.isFinite(pn) && pn >= 1 && pn <= 1000 ? pn : 1;
  const supabase = await createClient();
  const [todo, done] = await Promise.all([
    supabase.from("client_drills").select(SELECT).eq("client_id", me.id).eq("status", "assigned").order("due_date", { ascending: true, nullsFirst: false }).order("assigned_at", { ascending: false }).limit(100),
    supabase.from("client_drills").select(SELECT, { count: "exact" }).eq("client_id", me.id).eq("status", "completed").order("completed_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
  ]);
  const today = localToday();
  const todoRows = (todo.data ?? []) as unknown as Row[];
  const doneRows = (done.data ?? []) as unknown as Row[];

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Practice</h1>
        <p className="mt-1 text-muted-foreground">Drills from your coach. Mark them done and tell Coach Iqbal how it went.</p>
      </div>
      {(todo.error || done.error) && <Alert variant="error">We could not load your drills. Refresh the page to try again.</Alert>}
      <section aria-labelledby="todo" className="space-y-3">
        <h2 id="todo" className="text-lg font-semibold">To do</h2>
        {todoRows.length === 0 ? <EmptyState title="Nothing to practise right now">When your coach gives you a drill it will show up here.</EmptyState> : <DrillList rows={todoRows} today={today} />}
      </section>
      {(doneRows.length > 0 || page > 1) && (
        <section aria-labelledby="done" className="space-y-3">
          <h2 id="done" className="text-lg font-semibold">Completed</h2>
          <DrillList rows={doneRows} today={today} />
          <Pager page={page} pageSize={PAGE} total={done.count ?? 0} hrefFor={(n) => `/app/practice?page=${n}`} />
        </section>
      )}
    </div>
  );
}
