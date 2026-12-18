import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { BookingCard } from "@/components/bookings/booking-card";
import { CoachBookingActions } from "@/components/bookings/coach-booking-actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { requireCoach } from "@/lib/auth/session";
import { BOOKING_SELECT, toView, type BookingRow } from "@/lib/bookings/queries";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Bookings" };
const PAGE = 20;
const TABS = [
  { key: "requests", label: "Needs action" },
  { key: "upcoming", label: "Upcoming" },
  { key: "past", label: "Past" },
  { key: "closed", label: "Cancelled" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function CoachBookingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCoach();
  const sp = await searchParams;
  const tabParam = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const tab: Tab = TABS.some((t) => t.key === tabParam) ? (tabParam as Tab) : "requests";
  const pageNum = Number.parseInt(String(Array.isArray(sp.page) ? sp.page[0] : sp.page ?? "1"), 10);
  const page = Number.isFinite(pageNum) && pageNum >= 1 && pageNum <= 1000 ? pageNum : 1;
  const supabase = await createClient();
  const nowIso = new Date().toISOString();
  // Needs action: new requests, change requests, and lessons that have ended but have no outcome yet.
  const needsAction = `status.eq.pending,and(status.eq.confirmed,change_request.not.is.null),and(status.eq.confirmed,ends_at.lte.${nowIso})`;

  let q = supabase.from("bookings").select(BOOKING_SELECT, { count: "exact" });
  if (tab === "requests") q = q.or(needsAction).order("starts_at", { ascending: true });
  else if (tab === "upcoming") q = q.eq("status", "confirmed").gt("ends_at", nowIso).order("starts_at", { ascending: true });
  else if (tab === "past") q = q.in("status", ["completed", "no_show"]).order("starts_at", { ascending: false });
  else q = q.in("status", ["cancelled", "rejected"]).order("starts_at", { ascending: false });
  const { data, count, error } = await q.range((page - 1) * PAGE, page * PAGE - 1);
  const rows = ((data ?? []) as unknown as BookingRow[]).map((r) => toView(r));

  const counts = await supabase.from("bookings").select("id", { count: "exact", head: true }).or(needsAction);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Bookings</h1>
          <p className="mt-1 text-muted-foreground">Requests, upcoming lessons and history.</p>
        </div>
        <Button asChild><Link href="/coach/bookings/new"><Plus aria-hidden /> Book for a client</Link></Button>
      </div>

      <nav aria-label="Booking filters" className="-mx-1 flex gap-1 overflow-x-auto px-1">
        {TABS.map((t) => (
          <Link key={t.key} href={`/coach/bookings?tab=${t.key}`} aria-current={t.key === tab ? "page" : undefined}
            className={cn("inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-medium", t.key === tab ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted border")}>
            {t.label}
            {t.key === "requests" && (counts.count ?? 0) > 0 && <span className={cn("rounded-full px-1.5 text-xs", t.key === tab ? "bg-white/20" : "bg-accent text-accent-foreground")}>{counts.count}</span>}
          </Link>
        ))}
      </nav>

      {error ? <Alert variant="error">We could not load bookings. Refresh the page to try again.</Alert> : rows.length === 0 ? (
        <EmptyState title={tab === "requests" ? "Nothing needs your attention" : "No bookings here"}>
          {tab === "requests" ? "New requests, change requests and finished lessons waiting to be marked will appear here." : undefined}
        </EmptyState>
      ) : (
        <div className="space-y-3">{rows.map((b) => (
          <BookingCard key={b.id} b={b} showClient={true}>
            <CoachBookingActions b={b} />
            <Button asChild size="sm" variant="ghost"><Link href={`/coach/clients/${b.clientId}`}>View client</Link></Button>
          </BookingCard>
        ))}</div>
      )}
      <Pager page={page} pageSize={PAGE} total={count ?? 0} hrefFor={(p) => `/coach/bookings?tab=${tab}&page=${p}`} />
    </div>
  );
}
