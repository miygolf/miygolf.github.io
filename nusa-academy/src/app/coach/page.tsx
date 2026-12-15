import type { Metadata } from "next";
import { CalendarDays, MapPin, UsersRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { StatCard } from "@/components/ui/stat-card";
import { requirePortal } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { refreshTidyCal } from "@/lib/tidycal/sync";
import { academyDayRange, formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Coach dashboard" };

const LEVEL: Record<string, string> = {
  new_to_golf: "New to golf", beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced", competitive: "Competitive",
};

export default async function CoachHome() {
  const access = await requirePortal("coach");
  if (!access.coach_id) {
    return <Alert tone="warning" title="Coach profile inactive">Your coach profile is not active. Please contact the academy.</Alert>;
  }
  // Lessons booked on the coach's TidyCal pack page (read again if older than a few minutes).
  await refreshTidyCal([access.coach_id], { maxAgeMinutes: 5, timeoutMs: 4000 });
  const supabase = await createClient();
  const today = academyDayRange();
  const weekEnd = new Date(Date.parse(today.start) + 7 * 86400000).toISOString();

  const [coach, sessionsToday, upcoming, students] = await Promise.all([
    supabase.from("coaches").select("display_name, title, coach_locations(locations(name))").eq("id", access.coach_id).single(),
    supabase
      .from("lesson_sessions")
      .select("id, starts_at, ends_at, capacity, status, locations(name), programmes(name), bookings(count)")
      .eq("coach_id", access.coach_id)
      .gte("starts_at", today.start)
      .lt("starts_at", today.end)
      .neq("status", "cancelled")
      .order("starts_at"),
    supabase
      .from("lesson_sessions")
      .select("id", { count: "exact", head: true })
      .eq("coach_id", access.coach_id)
      .eq("status", "scheduled")
      .gte("starts_at", today.end)
      .lt("starts_at", weekEnd),
    supabase
      .from("student_coaches")
      .select("is_primary, students(id, first_name, last_name, experience_level, handicap, is_junior, status)")
      .eq("coach_id", access.coach_id),
  ]);

  type Loc = { locations: { name: string } | null };
  const locations = ((coach.data?.coach_locations ?? []) as unknown as Loc[]).map((l) => l.locations?.name).filter(Boolean);
  type S = { id: string; first_name: string; last_name: string; experience_level: string; handicap: number | null; is_junior: boolean; status: string };
  const myStudents = ((students.data ?? []) as unknown as { students: S | null }[]).map((r) => r.students).filter(Boolean) as S[];
  type Sess = { id: string; starts_at: string; ends_at: string; capacity: number; locations: { name: string } | null; programmes: { name: string } | null; bookings: { count: number }[] };
  const sessions = (sessionsToday.data ?? []) as unknown as Sess[];

  return (
    <>
      <PageHeader
        eyebrow={coach.data?.title ?? "Coach"}
        title={`Today, ${coach.data?.display_name ?? access.full_name}`}
        description={locations.length ? `Coaching at ${locations.join(" · ")}` : "No locations assigned yet — the academy will add them."}
      />
      <div data-tour="stats" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 max-lg:[&>*:last-child:nth-child(odd)]:col-span-2">
        <StatCard label="Lessons today" value={sessions.length} icon={CalendarDays} />
        <StatCard label="Next 7 days" value={upcoming.count ?? 0} icon={CalendarDays} />
        <StatCard label="Assigned students" value={myStudents.length} icon={UsersRound} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card data-tour="today">
          <CardHeader title="Today's schedule" />
          {sessions.length === 0 ? (
            <EmptyState icon={CalendarDays} title="No lessons today" description="Booked lessons appear here automatically." />
          ) : (
            <ul className="divide-y divide-mist">
              {sessions.map((s) => (
                <li key={s.id} className="flex items-center gap-4 px-5 py-3.5">
                  <div className="w-16 text-sm font-semibold tabular-nums">{formatDateTime(s.starts_at, { day: undefined, month: undefined })}</div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{s.programmes?.name}</p>
                    <p className="flex items-center gap-1 text-xs text-slate">
                      <MapPin className="h-3 w-3" aria-hidden="true" /> {s.locations?.name}
                    </p>
                  </div>
                  <Badge>
                    {s.bookings[0]?.count ?? 0}/{s.capacity}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card data-tour="students">
          <CardHeader title="My students" />
          {myStudents.length === 0 ? (
            <EmptyState icon={UsersRound} title="No students assigned yet" description="The academy assigns students to you, and students who book you appear here." />
          ) : (
            <ul className="divide-y divide-mist">
              {myStudents.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar name={`${s.first_name} ${s.last_name}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {s.first_name} {s.last_name}
                    </p>
                    <p className="text-xs text-slate">
                      {LEVEL[s.experience_level]}
                      {s.handicap !== null && ` · HCP ${s.handicap}`}
                    </p>
                  </div>
                  {s.is_junior && <Badge tone="info">Junior</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
