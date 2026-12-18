import type { Metadata } from "next";
import Link from "next/link";
import { Bell, CalendarClock, CreditCard, Dumbbell, Target } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActiveClient } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/datetime";
import { availableCredits } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Home" };

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function ClientDashboard() {
  const me = await requireActiveClient();
  const supabase = await createClient();
  const nowIso = new Date().toISOString();

  // RLS limits every query below to this client's own rows.
  const [next, requests, packages, drills, latest, unread, goals] = await Promise.all([
    supabase.from("bookings").select("id, starts_at, lesson_types(name), locations(name)").eq("status", "confirmed").gte("starts_at", nowIso).order("starts_at").limit(1).maybeSingle(),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("client_packages").select("total_credits, reserved_credits, used_credits, expires_at").eq("status", "active"),
    supabase.from("client_drills").select("id", { count: "exact", head: true }).eq("status", "assigned"),
    supabase.from("lessons").select("id, lesson_at, next_session_goals").order("lesson_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase.from("profiles").select("goals").eq("id", me.id).maybeSingle(),
  ]);
  const failed = [next, requests, packages, drills, latest, unread, goals].some((r) => r.error);
  const credits = ((packages.data ?? []) as { total_credits: number; reserved_credits: number; used_credits: number; expires_at: string | null }[])
    .filter((p) => !p.expires_at || p.expires_at > nowIso)
    .reduce((s, p) => s + availableCredits(p), 0);
  const nb = next.data as { starts_at: string; lesson_types: { name: string } | { name: string }[] | null; locations: { name: string } | { name: string }[] | null } | null;
  const lesson = latest.data as { lesson_at: string; next_session_goals: string | null } | null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Hi {me.fullName.split(" ")[0]}</h1>
        <p className="mt-1 text-muted-foreground">Here is where your game stands.</p>
      </div>
      {failed && <Alert variant="error">Some of your information could not be loaded. Refresh to try again.</Alert>}

      <Card className="border-primary/20 bg-primary text-primary-foreground">
        <CardContent className="flex items-start gap-4 p-5 pt-5 sm:p-6 sm:pt-6">
          <CalendarClock className="mt-0.5 size-6 shrink-0 text-accent" aria-hidden />
          <div>
            <p className="text-sm text-primary-foreground/75">Next lesson</p>
            {nb ? (
              <>
                <p className="mt-0.5 text-lg font-semibold">{formatDateTime(nb.starts_at, { weekday: "short" })}</p>
                <p className="text-sm text-primary-foreground/80">{one(nb.lesson_types)?.name} · {one(nb.locations)?.name}</p>
              </>
            ) : (
              <p className="mt-0.5 text-lg font-semibold">No lesson booked yet</p>
            )}
            {(requests.count ?? 0) > 0 && <p className="mt-2 text-sm text-primary-foreground/80">{requests.count} request{requests.count === 1 ? "" : "s"} waiting for your coach</p>}
            <Button asChild variant="accent" size="sm" className="mt-3"><Link href={nb ? "/app/bookings" : "/app/bookings/new"}>{nb ? "My bookings" : "Book a lesson"}</Link></Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Lesson credits", value: credits, icon: CreditCard, href: "/app/packages" },
          { label: "Drills to do", value: drills.count ?? 0, icon: Dumbbell, href: "/app/practice" },
          { label: "Unread updates", value: unread.count ?? 0, icon: Bell, href: "/app/notifications" },
        ].map(({ label, value, icon: Icon, href }) => (
          <Link key={label} href={href} className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            <Card className="h-full transition-colors hover:bg-muted/50">
              <CardContent className="p-3 pt-3 text-center sm:p-4 sm:pt-4">
                <Icon className="mx-auto size-4 text-primary" aria-hidden />
                <p className="mt-1.5 text-xl font-semibold tabular-nums">{value}</p>
                <p className="text-[11px] leading-tight text-muted-foreground sm:text-xs">{label}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader><CardTitle>From your last lesson</CardTitle>{lesson && <CardDescription>{formatDateTime(lesson.lesson_at)}</CardDescription>}</CardHeader>
        <CardContent>
          {lesson?.next_session_goals ? <p className="whitespace-pre-wrap text-sm">{lesson.next_session_goals}</p> : <p className="text-sm text-muted-foreground">Your coach&apos;s lesson reports will appear here once published.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2"><Target className="size-4 text-primary" aria-hidden /> Your goals</CardTitle>
          <Link href="/app/profile" className="text-sm font-medium text-primary hover:underline">Edit</Link>
        </CardHeader>
        <CardContent>
          {goals.data?.goals ? <p className="whitespace-pre-wrap text-sm">{goals.data.goals}</p> : <p className="text-sm text-muted-foreground">Add your coaching goals so Coach Iqbal can plan your lessons around them.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
