import type { Metadata } from "next";
import Link from "next/link";
import { Ban, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireCoach } from "@/lib/auth/session";
import { addDays, dayOf, formatDayLabel, formatTime, isDateString, localToday, weekStart, zonedToUtc } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Calendar" };
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

interface Item { id: string; status: string; starts_at: string; ends_at: string; client_id: string; client: { full_name: string } | { full_name: string }[] | null; lesson_types: { name: string } | { name: string }[] | null; locations: { name: string } | { name: string }[] | null }
interface Block { id: string; starts_at: string; ends_at: string; reason: string | null; locations: { name: string } | { name: string }[] | null }

/** Week view (Monday to Sunday), laid out as one column per day on desktop and a day-by-day list on phones. */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  const raw = (await searchParams).week;
  const w = Array.isArray(raw) ? raw[0] : raw;
  const today = localToday();
  const start = weekStart(isDateString(w) ? w : today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const from = zonedToUtc(start).toISOString();
  const to = zonedToUtc(addDays(start, 7)).toISOString();

  const supabase = await createClient();
  const [bookings, blocks] = await Promise.all([
    supabase.from("bookings")
      .select("id, status, starts_at, ends_at, client_id, client:profiles!bookings_client_id_fkey(full_name), lesson_types(name), locations(name)")
      .in("status", ["pending", "confirmed", "completed", "no_show"]).gte("starts_at", from).lt("starts_at", to).order("starts_at"),
    supabase.from("availability_exceptions").select("id, starts_at, ends_at, reason, locations(name)").eq("kind", "blocked").lt("starts_at", to).gt("ends_at", from).order("starts_at"),
  ]);
  const failed = bookings.error || blocks.error;
  const items = (bookings.data ?? []) as unknown as Item[];
  const blockList = (blocks.data ?? []) as unknown as Block[];
  const label = `${formatDayLabel(days[0]!, { day: "numeric", month: "short" })} – ${formatDayLabel(days[6]!, { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Calendar</h1>
          <p className="mt-1 text-muted-foreground">{label}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm"><Link href={`/coach/calendar?week=${addDays(start, -7)}`} aria-label="Previous week"><ChevronLeft aria-hidden /></Link></Button>
          <Button asChild variant="outline" size="sm"><Link href="/coach/calendar">This week</Link></Button>
          <Button asChild variant="outline" size="sm"><Link href={`/coach/calendar?week=${addDays(start, 7)}`} aria-label="Next week"><ChevronRight aria-hidden /></Link></Button>
          <Button asChild size="sm"><Link href="/coach/bookings/new"><Plus aria-hidden /> Book</Link></Button>
        </div>
      </div>

      {failed && <Alert variant="error">The calendar could not be loaded. Refresh the page to try again.</Alert>}

      <div className="grid gap-3 lg:grid-cols-7">
        {days.map((d) => {
          const dayItems = items.filter((i) => dayOf(i.starts_at) === d);
          const dayBlocks = blockList.filter((b) => dayOf(b.starts_at) <= d && dayOf(new Date(Date.parse(b.ends_at) - 1)) >= d);
          const isToday = d === today;
          return (
            <section key={d} aria-label={formatDayLabel(d, { weekday: "long", day: "numeric", month: "long" })} className={cn("min-h-24 rounded-xl border bg-card p-3", isToday && "border-primary ring-1 ring-primary")}>
              <h2 className="mb-2 flex items-baseline justify-between text-sm font-semibold">
                <span>{formatDayLabel(d, { weekday: "short" })} <span className="text-muted-foreground">{formatDayLabel(d, { day: "numeric", month: "short" })}</span></span>
                {isToday && <span className="text-xs font-medium text-primary">Today</span>}
              </h2>
              {dayBlocks.map((b) => (
                <p key={b.id} className="mb-2 flex items-start gap-1.5 rounded-md bg-muted px-2 py-1.5 text-xs text-muted-foreground"><Ban className="mt-0.5 size-3 shrink-0" aria-hidden />Blocked{one(b.locations) ? ` · ${one(b.locations)!.name}` : ""}{b.reason ? ` · ${b.reason}` : ""}</p>
              ))}
              {dayItems.length === 0 && dayBlocks.length === 0 && <p className="text-xs text-muted-foreground">Free</p>}
              <ul className="space-y-2">
                {dayItems.map((i) => (
                  <li key={i.id}>
                    <Link href={i.status === "pending" ? "/coach/bookings?tab=requests" : `/coach/clients/${i.client_id}`}
                      className={cn("block rounded-lg border-l-4 bg-secondary/60 px-2.5 py-2 text-sm hover:bg-secondary", i.status === "pending" ? "border-warning" : i.status === "confirmed" ? "border-primary" : "border-muted-foreground")}>
                      <span className="block font-semibold tabular-nums">{formatTime(i.starts_at)}</span>
                      <span className="block truncate">{one(i.client)?.full_name ?? "Client"}</span>
                      <span className="block truncate text-xs text-muted-foreground">{one(i.lesson_types)?.name} · {one(i.locations)?.name}</span>
                      {i.status !== "confirmed" && <span className="mt-1 inline-block"><StatusBadge status={i.status} /></span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">Cancelled and declined bookings are not shown. Times are Malaysia time.</p>
    </div>
  );
}
