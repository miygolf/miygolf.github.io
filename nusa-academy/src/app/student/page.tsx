import type { Metadata } from "next";
import { CalendarDays, Dumbbell, MessageSquareText, Ticket } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { StatCard } from "@/components/ui/stat-card";
import { JourneyRail, StageBadge } from "@/features/journey/stage-badge";
import { requirePortal } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime } from "@/lib/utils";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: "My journey" };

export default async function StudentHome() {
  const access = await requirePortal("student");
  if (!access.student_id) return <Alert tone="warning">Your student profile is not set up yet. Please contact the academy.</Alert>;
  const supabase = await createClient();
  const sid = access.student_id;
  const nowIso = new Date().toISOString();

  const [student, coaches, bookings, balances, note, drills] = await Promise.all([
    supabase.from("students").select("first_name, experience_level, handicap, goals, nusa_stage").eq("id", sid).single(),
    supabase.from("student_coaches").select("is_primary, coaches(display_name, title)").eq("student_id", sid),
    supabase
      .from("bookings")
      .select("id, starts_at, status, coaches(display_name), locations(name), programmes(name)")
      .eq("student_id", sid)
      .in("status", ["requested", "confirmed"])
      .gte("starts_at", nowIso)
      .order("starts_at")
      .limit(5),
    supabase.from("package_balances").select("package_purchase_id, package_name, credits_remaining, expires_at").eq("student_id", sid).eq("status", "active"),
    supabase
      .from("coaching_notes")
      .select("stage, lesson_date, technical_feedback, practice_recommendations, coaches(display_name)")
      .eq("student_id", sid)
      .not("published_at", "is", null)
      .order("lesson_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("student_drills").select("id", { count: "exact", head: true }).eq("student_id", sid).in("status", ["assigned", "in_progress"]),
  ]);

  type Bk = { id: string; starts_at: string; status: string; coaches: { display_name: string } | null; locations: { name: string } | null; programmes: { name: string } | null };
  const upcoming = (bookings.data ?? []) as unknown as Bk[];
  const credits = (balances.data ?? []).reduce((sum, b) => sum + Number(b.credits_remaining ?? 0), 0);
  type Co = { is_primary: boolean; coaches: { display_name: string; title: string | null } | null };
  const myCoaches = (coaches.data ?? []) as unknown as Co[];
  const latest = note.data as unknown as { stage: string; lesson_date: string; technical_feedback: string | null; practice_recommendations: string | null; coaches: { display_name: string } | null } | null;

  return (
    <>
      <PageHeader eyebrow={`Your ${BRAND.journey}`} title={`Hi, ${student.data?.first_name ?? access.full_name}`} description={student.data?.goals ?? "Set your goals with your coach at your first lesson."} />
      <Card className="mb-6" data-tour="journey">
        <CardBody>
          <JourneyRail current={student.data?.nusa_stage ?? "nurture"} />
          <div className="mt-4 flex flex-wrap gap-2">
            <ButtonLink href="/student/progress" size="sm" variant="secondary">Progress & videos</ButtonLink>
            <ButtonLink href="/student/practice" size="sm" variant="ghost">My drills</ButtonLink>
          </div>
        </CardBody>
      </Card>
      <div data-tour="stats" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 max-lg:[&>*:last-child:nth-child(odd)]:col-span-2">
        <StatCard label="Upcoming lessons" value={upcoming.length} icon={CalendarDays} />
        <StatCard label="Lesson credits left" value={credits} icon={Ticket} />
        <StatCard label="Drills to practise" value={drills.count ?? 0} icon={Dumbbell} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card data-tour="upcoming">
          <CardHeader title="Upcoming lessons" />
          {upcoming.length === 0 ? (
            <EmptyState icon={CalendarDays} title="No lessons booked" description="Pick a coach and a time that suits you." action={<ButtonLink href="/student/book">Book a lesson</ButtonLink>} />
          ) : (
            <ul className="divide-y divide-mist">
              {upcoming.map((b) => (
                <li key={b.id} className="flex items-center gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{formatDateTime(b.starts_at, { weekday: "short" })}</p>
                    <p className="truncate text-xs text-slate">
                      {b.programmes?.name} · {b.coaches?.display_name} · {b.locations?.name}
                    </p>
                  </div>
                  <Badge tone={b.status === "confirmed" ? "success" : "warning"}>{b.status === "confirmed" ? "Confirmed" : "Awaiting approval"}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card data-tour="feedback">
          <CardHeader title="Latest coaching feedback" action={latest ? <ButtonLink href="/student/progress?tab=notes" size="sm" variant="ghost">All notes</ButtonLink> : undefined} />
          {latest ? (
            <CardBody className="space-y-3">
              <div className="flex items-center gap-2">
                <StageBadge stage={latest.stage} />
                <span className="text-xs text-slate">
                  {formatDate(latest.lesson_date)} · {latest.coaches?.display_name}
                </span>
              </div>
              {latest.technical_feedback && <p className="text-sm">{latest.technical_feedback}</p>}
              {latest.practice_recommendations && (
                <p className="rounded-xl bg-paper p-3 text-sm">
                  <span className="font-medium">Practise: </span>
                  {latest.practice_recommendations}
                </p>
              )}
            </CardBody>
          ) : (
            <EmptyState icon={MessageSquareText} title="No feedback yet" description="Your coach's lesson notes appear here after each lesson." />
          )}
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="My coaches" />
          <CardBody className="flex flex-wrap gap-2">
            {myCoaches.length === 0 && <p className="text-sm text-slate">The academy will assign your coach.</p>}
            {myCoaches.map((c, i) => (
              <Badge key={i} tone={c.is_primary ? "dark" : "neutral"}>
                {c.coaches?.display_name}
                {c.is_primary && " · Primary"}
              </Badge>
            ))}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
