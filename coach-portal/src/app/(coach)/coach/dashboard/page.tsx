import type { Metadata } from "next";
import { Users, UserCheck, Hourglass } from "lucide-react";
import { PendingApprovals } from "@/components/coach/pending-approvals";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireCoach } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Dashboard" };

function Stat({ label, value, icon: Icon }: { label: string; value: number; icon: typeof Users }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-5 sm:p-5">
        <span className="flex size-11 items-center justify-center rounded-lg bg-secondary text-primary"><Icon className="size-5" aria-hidden /></span>
        <div>
          <p className="text-2xl font-semibold leading-none tabular-nums">{value}</p>
          <p className="mt-1 text-sm text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export default async function CoachDashboard() {
  const me = await requireCoach();
  const supabase = await createClient();

  // Real counts from the database (RLS: the coach can read every client).
  const [active, pending, pendingList] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "client").eq("status", "active"),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "client").eq("status", "pending"),
    supabase.from("profiles").select("id, full_name, email, phone, created_at").eq("role", "client").eq("status", "pending").order("created_at").limit(20),
  ]);
  const failed = active.error || pending.error || pendingList.error;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Welcome, {me.fullName.split(" ")[0]}</h1>
        <p className="mt-1 text-muted-foreground">Here is what needs your attention.</p>
      </div>

      {failed && <Alert variant="error">We could not load your dashboard data. Refresh the page to try again.</Alert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Stat label="Active clients" value={active.count ?? 0} icon={UserCheck} />
        <Stat label="Awaiting approval" value={pending.count ?? 0} icon={Hourglass} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registration requests</CardTitle>
          <CardDescription>New students stay locked out of the portal until you approve them.</CardDescription>
        </CardHeader>
        <CardContent>
          {(pendingList.data ?? []).length === 0 ? (
            <p className="rounded-lg bg-muted px-4 py-6 text-center text-sm text-muted-foreground">No registrations are waiting for approval.</p>
          ) : (
            <PendingApprovals
              clients={(pendingList.data ?? []).map((c) => ({
                id: c.id,
                fullName: c.full_name,
                email: c.email,
                phone: c.phone,
                requestedAt: formatDateTime(c.created_at),
              }))}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
