import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { NewBookingForm } from "@/components/bookings/new-booking-form";
import { Alert } from "@/components/ui/alert";
import { requireActiveClient } from "@/lib/auth/session";
import { creditsFor } from "@/lib/bookings/slots";
import { formatMYR } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Book a lesson" };

export default async function NewBookingPage() {
  await requireActiveClient();
  const supabase = await createClient();
  const [types, locations, packages, settings] = await Promise.all([
    supabase.from("lesson_types").select("id, name, duration_minutes, price_sen").eq("active", true).order("sort_order").order("name"),
    supabase.from("locations").select("id, name").eq("active", true).order("sort_order").order("name"),
    supabase.from("client_packages").select("total_credits, reserved_credits, used_credits, expires_at, status"),
    supabase.from("coach_settings").select("min_advance_hours, cancellation_notice_hours").maybeSingle(),
  ]);
  const failed = [types, locations, packages, settings].some((r) => r.error);
  const s = settings.data as { min_advance_hours: number; cancellation_notice_hours: number } | null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/app/bookings" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> My bookings</Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Book a lesson</h1>
        {s && <p className="mt-1 text-muted-foreground">Book at least {s.min_advance_hours} hours ahead. Times are Malaysia time.</p>}
      </div>
      {failed ? <Alert variant="error">We could not load the booking options. Refresh the page to try again.</Alert> : (
        <NewBookingForm
          types={((types.data ?? []) as { id: string; name: string; duration_minutes: number; price_sen: number }[]).map((t) => ({ id: t.id, name: t.name, durationMinutes: t.duration_minutes, priceLabel: formatMYR(t.price_sen) }))}
          locations={((locations.data ?? []) as { id: string; name: string }[])}
          credits={creditsFor((packages.data ?? []) as Parameters<typeof creditsFor>[0])}
          doneHref="/app/bookings"
        />
      )}
    </div>
  );
}
