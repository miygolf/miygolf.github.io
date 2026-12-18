import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, Hourglass, Inbox, UserCheck, Wallet } from "lucide-react";
import { PendingApprovals } from "@/components/coach/pending-approvals";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { requireCoach } from "@/lib/auth/session";
import { formatDateTime, localMonthStart } from "@/lib/datetime";
import { formatMYR } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Dashboard" };

function Stat({ label, value, icon: Icon, hint }: { label: string; value: string; icon: typeof Inbox; hint?: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-4 pt-4 sm:p-5 sm:pt-5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary"><Icon className="size-5" aria-hidden /></span>
        <div className="min-w-0">
          <p className="truncate text-xl font-semibold leading-none tabular-nums sm:text-2xl">{value}</p>
          <p className="mt-1 text-sm text-muted-foreground">{label}</p>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export default async function CoachDashboard() {
  const me = await requireCoach();
  const supabase = await createClient();
  const now = new Date();
  const inAWeek = new Date(now.getTime() + 7 * 86_400_000);

  // Every number below comes from the database; nothing is sample data.
  const [active, pending, pendingList, requests, upcoming, monthPayments] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "client").eq("status", "active"),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "client").eq("status", "pending"),
    supabase.from("profiles").select("id, full_name, email, phone, created_at").eq("role", "client").eq("status", "pending").order("created_at").limit(20),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("bookings")
      .select("id, starts_at, ends_at, client:profiles!bookings_client_id_fkey(full_name), lesson_types(name), locations(name)", { count: "exact" })
      .eq("status", "confirmed").gte("starts_at", now.toISOString()).lt("starts_at", inAWeek.toISOString())
      .order("starts_at").limit(6),
    supabase.from("payments").select("paid_sen, status").gte("paid_at", localMonthStart(now)).neq("status", "refunded"),
  ]);
  const failed = [active, pending, pendingList, requests, upcoming, monthPayments].some((r) => r.error);
  const received = ((monthPayments.data ?? []) as { paid_sen: number }[]).reduce((s, p) => s + p.paid_sen, 0);
  type Upcoming = { id: string; starts_at: string; client: { full_name: string } | { full_name: string }[] | null; lesson_types: { name: string } | { name: string }[] | null; locations: { name: string } | { name: string }[] | null };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Welcome, {me.fullName.split(" ")[0]}</h1>
        <p className="mt-1 text-muted-foreground">Here is what needs your attention.</p>
      </div>

      {failed && <Alert variant="error">Some dashboard data could not be loaded. Refresh the page to try again.</Alert>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Lessons in the next 7 days" value={String(upcoming.count ?? 0)} icon={CalendarClock} />
        <Stat label="Booking requests" value={String(requests.count ?? 0)} icon={Inbox} />
        <Stat label="Registrations waiting" value={String(pending.count ?? 0)} icon={Hourglass} />
        <Stat label="Active clients" value={String(active.count ?? 0)} icon={UserCheck} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Coming up</CardTitle><CardDescription>Confirmed lessons in the next 7 days.</CardDescription></CardHeader>
          <CardContent>
            {((upcoming.data ?? []) as Upcoming[]).length === 0 ? (
              <EmptyState title="No lessons in the next 7 days" />
            ) : (
              <ul className="divide-y">
                {((upcoming.data ?? []) as Upcoming[]).map((b) => (
                  <li key={b.id} className="py-3 first:pt-0 last:pb-0">
                    <p className="font-medium">{one(b.client)?.full_name ?? "Client"}</p>
                    <p className="text-sm text-muted-foreground">{formatDateTime(b.starts_at)} · {one(b.lesson_types)?.name} · {one(b.locations)?.name}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>This month</CardTitle><CardDescription>Payments you recorded as received (manual entries, not bank-verified).</CardDescription></CardHeader>
          <CardContent className="flex items-center gap-4">
            <span className="flex size-11 items-center justify-center rounded-lg bg-secondary text-primary"><Wallet className="size-5" aria-hidden /></span>
            <p className="text-2xl font-semibold tabular-nums">{formatMYR(received)}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registration requests</CardTitle>
          <CardDescription>New students stay locked out of the portal until you approve them. <Link href="/coach/clients?status=pending" className="font-medium text-primary hover:underline">See all pending</Link></CardDescription>
        </CardHeader>
        <CardContent>
          {(pendingList.data ?? []).length === 0 ? (
            <EmptyState title="No registrations are waiting for approval" />
          ) : (
            <PendingApprovals
              clients={((pendingList.data ?? []) as { id: string; full_name: string; email: string; phone: string | null; created_at: string }[]).map((c) => ({
                id: c.id, fullName: c.full_name, email: c.email, phone: c.phone, requestedAt: formatDateTime(c.created_at),
              }))}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
