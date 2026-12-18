import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { NewBookingForm } from "@/components/bookings/new-booking-form";
import { Alert } from "@/components/ui/alert";
import { requireCoach } from "@/lib/auth/session";
import { formatMYR } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Book for a client" };

export default async function CoachNewBookingPage() {
  await requireCoach();
  const supabase = await createClient();
  const [types, locations, clients] = await Promise.all([
    supabase.from("lesson_types").select("id, name, duration_minutes, price_sen").eq("active", true).order("sort_order").order("name"),
    supabase.from("locations").select("id, name").eq("active", true).order("sort_order").order("name"),
    supabase.from("profiles").select("id, full_name").eq("role", "client").eq("status", "active").order("full_name").limit(500),
  ]);
  const failed = [types, locations, clients].some((r) => r.error);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/coach/bookings" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden /> Bookings</Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Book for a client</h1>
        <p className="mt-1 text-muted-foreground">The lesson is confirmed at once and the client is notified.</p>
      </div>
      {failed ? <Alert variant="error">We could not load the form. Refresh the page to try again.</Alert> : (
        <NewBookingForm
          types={((types.data ?? []) as { id: string; name: string; duration_minutes: number; price_sen: number }[]).map((t) => ({ id: t.id, name: t.name, durationMinutes: t.duration_minutes, priceLabel: formatMYR(t.price_sen) }))}
          locations={(locations.data ?? []) as { id: string; name: string }[]}
          credits={1}
          clients={((clients.data ?? []) as { id: string; full_name: string }[]).map((c) => ({ id: c.id, name: c.full_name }))}
          doneHref="/coach/bookings?tab=upcoming"
        />
      )}
    </div>
  );
}
