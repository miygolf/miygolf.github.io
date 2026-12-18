import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { BookingCard } from "@/components/bookings/booking-card";
import { ClientBookingActions } from "@/components/bookings/client-booking-actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { requireActiveClient } from "@/lib/auth/session";
import { BOOKING_SELECT, toView, type BookingRow } from "@/lib/bookings/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My bookings" };

export default async function MyBookingsPage() {
  const me = await requireActiveClient();
  const supabase = await createClient();
  const now = new Date();
  const { data, error } = await supabase.from("bookings").select(BOOKING_SELECT).eq("client_id", me.id).order("starts_at", { ascending: false }).limit(100);
  const all = ((data ?? []) as unknown as BookingRow[]).map((r) => toView(r, now));
  const open = all.filter((b) => b.status === "pending" || (b.status === "confirmed" && !b.started)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const past = all.filter((b) => !open.includes(b));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">My bookings</h1>
          <p className="mt-1 text-muted-foreground">Upcoming lessons and requests.</p>
        </div>
        <Button asChild><Link href="/app/bookings/new"><Plus aria-hidden /> Book a lesson</Link></Button>
      </div>

      {error ? <Alert variant="error">We could not load your bookings. Refresh the page to try again.</Alert> : (
        <>
          <section aria-labelledby="up" className="space-y-3">
            <h2 id="up" className="text-lg font-semibold">Upcoming and pending</h2>
            {open.length === 0 ? <EmptyState title="No upcoming lessons">Book a time that suits you and your coach will take it from there.</EmptyState> : (
              <div className="space-y-3">{open.map((b) => <BookingCard key={b.id} b={b}><ClientBookingActions b={b} /></BookingCard>)}</div>
            )}
          </section>
          {past.length > 0 && (
            <section aria-labelledby="past" className="space-y-3">
              <h2 id="past" className="text-lg font-semibold">History</h2>
              <div className="space-y-3">{past.map((b) => <BookingCard key={b.id} b={b} />)}</div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
