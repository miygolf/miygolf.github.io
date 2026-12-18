import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AvailabilityManager, ExceptionsManager, type ExceptionView, type RuleView } from "@/components/settings/availability-manager";
import { BookingRulesForm } from "@/components/settings/booking-rules-form";
import { LessonTypesManager, LocationsManager } from "@/components/settings/catalogue-managers";
import { requireCoach } from "@/lib/auth/session";
import { formatDateTime, formatDate } from "@/lib/datetime";
import { formatMYR } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings" };

const hhmm = (t: string) => t.slice(0, 5);
const sen = (n: number) => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function SettingsPage() {
  await requireCoach();
  const supabase = await createClient();
  const [settings, locations, types, rules, exceptions] = await Promise.all([
    supabase.from("coach_settings").select("*").maybeSingle(),
    supabase.from("locations").select("id, name, address, notes, active").order("sort_order").order("name"),
    supabase.from("lesson_types").select("id, name, description, duration_minutes, price_sen, active").order("sort_order").order("name"),
    supabase.from("availability_rules").select("id, location_id, weekday, start_time, end_time, booking_mode, locations(name)").eq("active", true).order("start_time"),
    supabase.from("availability_exceptions").select("id, kind, starts_at, ends_at, reason, locations(name)").gte("ends_at", new Date().toISOString()).order("starts_at").limit(50),
  ]);
  const failed = [settings, locations, types, rules, exceptions].some((r) => r.error);
  const s = settings.data as { display_name: string; contact_phone: string | null; default_duration_minutes: number; buffer_minutes: number; min_advance_hours: number; cancellation_notice_hours: number; default_booking_mode: "instant" | "approval" } | null;

  const locs = (locations.data ?? []) as { id: string; name: string; address: string | null; notes: string | null; active: boolean }[];
  const ruleViews: RuleView[] = ((rules.data ?? []) as { id: string; location_id: string; weekday: number; start_time: string; end_time: string; booking_mode: "instant" | "approval"; locations: { name: string } | { name: string }[] | null }[])
    .map((r) => ({ id: r.id, locationId: r.location_id, locationName: one(r.locations)?.name ?? "—", weekday: r.weekday, start: hhmm(r.start_time), end: hhmm(r.end_time), mode: r.booking_mode }));
  const exViews: ExceptionView[] = ((exceptions.data ?? []) as { id: string; kind: "blocked" | "extra"; starts_at: string; ends_at: string; reason: string | null; locations: { name: string } | { name: string }[] | null }[])
    .map((x) => {
      const sameDay = formatDate(x.starts_at) === formatDate(new Date(new Date(x.ends_at).getTime() - 1));
      return { id: x.id, kind: x.kind, locationName: one(x.locations)?.name ?? null, reason: x.reason, label: sameDay ? `${formatDateTime(x.starts_at)} – ${formatDateTime(x.ends_at, { day: undefined, month: undefined, year: undefined })}` : `${formatDateTime(x.starts_at)} → ${formatDateTime(x.ends_at)}` };
    });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Settings</h1>
        <p className="mt-1 text-muted-foreground">Where you coach, what you offer, and when clients can book.</p>
      </div>
      {failed && <Alert variant="error">Some settings could not be loaded. Refresh the page to try again.</Alert>}

      <Card>
        <CardHeader><CardTitle>Booking rules</CardTitle><CardDescription>Lesson length, buffer and notice period. Changes apply to new bookings only.</CardDescription></CardHeader>
        <CardContent>
          {s ? <BookingRulesForm rules={{ displayName: s.display_name, contactPhone: s.contact_phone ?? "", defaultDurationMinutes: s.default_duration_minutes, bufferMinutes: s.buffer_minutes, minAdvanceHours: s.min_advance_hours, cancellationNoticeHours: s.cancellation_notice_hours, defaultBookingMode: s.default_booking_mode }} /> : <p className="text-sm text-muted-foreground">Settings are not available.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Locations</CardTitle><CardDescription>Hidden locations cannot be booked, but old lessons keep their location.</CardDescription></CardHeader>
        <CardContent><LocationsManager locations={locs.map((l) => ({ id: l.id, name: l.name, address: l.address ?? "", notes: l.notes ?? "", active: l.active }))} /></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Lesson types</CardTitle><CardDescription>What clients can book, with length and price.</CardDescription></CardHeader>
        <CardContent>
          <LessonTypesManager types={((types.data ?? []) as { id: string; name: string; description: string | null; duration_minutes: number; price_sen: number; active: boolean }[]).map((t) => ({ id: t.id, name: t.name, description: t.description ?? "", durationMinutes: t.duration_minutes, priceText: sen(t.price_sen), priceLabel: formatMYR(t.price_sen), active: t.active }))} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Weekly availability</CardTitle><CardDescription>Choose per window whether clients book instantly or send a request for you to approve.</CardDescription></CardHeader>
        <CardContent><AvailabilityManager rules={ruleViews} locations={locs.filter((l) => l.active).map((l) => ({ id: l.id, name: l.name }))} defaultMode={s?.default_booking_mode ?? "approval"} /></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Time off and extra sessions</CardTitle><CardDescription>Upcoming one-off changes to your weekly hours.</CardDescription></CardHeader>
        <CardContent><ExceptionsManager items={exViews} locations={locs.filter((l) => l.active).map((l) => ({ id: l.id, name: l.name }))} /></CardContent>
      </Card>
    </div>
  );
}
