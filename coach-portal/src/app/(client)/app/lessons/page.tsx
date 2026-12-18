import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Film } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { requireActiveClient } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My lessons" };
const PAGE = 20;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function MyLessonsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireActiveClient();
  const raw = (await searchParams).page;
  const pn = Number.parseInt(String(Array.isArray(raw) ? raw[0] : raw ?? "1"), 10);
  const page = Number.isFinite(pn) && pn >= 1 && pn <= 1000 ? pn : 1;
  const supabase = await createClient();
  // RLS already limits this to the client's own PUBLISHED reports; the filter just makes the intent explicit.
  const { data, count, error } = await supabase.from("lessons").select("id, lesson_at, next_session_goals, locations(name), lesson_media(count)", { count: "exact" })
    .eq("client_id", me.id).not("published_at", "is", null).order("lesson_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  type Row = { id: string; lesson_at: string; next_session_goals: string | null; locations: { name: string } | { name: string }[] | null; lesson_media: { count: number }[] | null };
  const rows = (data ?? []) as unknown as Row[];
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">My lessons</h1>
        <p className="mt-1 text-muted-foreground">Reports, swing videos and goals from your coach.</p>
      </div>
      {error ? <Alert variant="error">We could not load your lessons. Refresh the page to try again.</Alert> : rows.length === 0 ? (
        <EmptyState title="No lesson reports yet">After each lesson your coach can publish a report with notes and swing videos. It will appear here.</EmptyState>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y">
            {rows.map((l) => (
              <li key={l.id}>
                <Link href={`/app/lessons/${l.id}`} className="flex items-center gap-3 px-4 py-4 hover:bg-muted/60 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{formatDateTime(l.lesson_at, { hour: undefined, minute: undefined, weekday: "short" })}</p>
                    <p className="truncate text-sm text-muted-foreground">{one(l.locations)?.name ?? "Lesson"}{l.next_session_goals ? ` · Next: ${l.next_session_goals}` : ""}</p>
                  </div>
                  {(l.lesson_media?.[0]?.count ?? 0) > 0 && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Film className="size-3.5" aria-hidden />{l.lesson_media?.[0]?.count}</span>}
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pager page={page} pageSize={PAGE} total={count ?? 0} hrefFor={(n) => `/app/lessons?page=${n}`} />
    </div>
  );
}
