import type { Metadata } from "next";
import { CalendarDays, Plus, UsersRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StageBadge } from "@/features/journey/stage-badge";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePortal } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: "My family" };

function age(dob: string | null) {
  if (!dob) return null;
  const d = new Date(dob);
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) a--;
  return a;
}

export default async function ParentHome({ searchParams }: { searchParams: Promise<{ added?: string }> }) {
  const access = await requirePortal("parent");
  const { added } = await searchParams;
  const supabase = await createClient();
  const { data: links, error } = await supabase
    .from("parent_students")
    .select("relationship, can_book, students(id, first_name, last_name, date_of_birth, is_junior, status, experience_level, nusa_stage)")
    .eq("parent_id", access.parent_id ?? "");

  type Child = { id: string; first_name: string; last_name: string; date_of_birth: string | null; is_junior: boolean; status: string; nusa_stage: string };
  const children = ((links ?? []) as unknown as { relationship: string; students: Child | null }[]).filter((l) => l.students);
  const ids = children.map((c) => c.students!.id);

  const { data: next } = ids.length
    ? await supabase
        .from("bookings")
        .select("student_id, starts_at, status, programmes(name)")
        .in("student_id", ids)
        .in("status", ["requested", "confirmed"])
        .gte("starts_at", new Date().toISOString())
        .order("starts_at")
    : { data: [] };
  const nextByStudent = new Map<string, { starts_at: string; status: string }>();
  for (const b of next ?? []) if (!nextByStudent.has(b.student_id)) nextByStudent.set(b.student_id, b);

  return (
    <>
      <PageHeader
        eyebrow="Parent / Guardian"
        title="My family"
        description="Only the juniors linked to your account are visible to you."
        actions={
          <ButtonLink href="/parent/register-junior" data-tour="add-junior">
            <Plus className="h-4 w-4" /> Add a junior
          </ButtonLink>
        }
      />
      {added && <Alert tone="success" className="mb-4">Junior registered. Guardian consent has been recorded.</Alert>}
      {error && <Alert tone="danger">Could not load your family: {error.message}</Alert>}
      {children.length === 0 ? (
        <Card data-tour="family">
          <EmptyState
            icon={UsersRound}
            title="No juniors linked yet"
            description={`Register your child here. If your child already trains with ${BRAND.short}, ask the academy to link them to your account.`}
            action={<ButtonLink href="/parent/register-junior">Register a junior</ButtonLink>}
          />
        </Card>
      ) : (
        <div data-tour="family" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {children.map(({ relationship, students: s }) => {
            const a = age(s!.date_of_birth);
            const nb = nextByStudent.get(s!.id);
            return (
              <Card key={s!.id} className="p-5">
                <div className="flex items-center gap-3">
                  <Avatar name={`${s!.first_name} ${s!.last_name}`} className="h-11 w-11" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {s!.first_name} {s!.last_name}
                    </p>
                    <p className="text-xs text-slate">
                      {a !== null ? `${a} years old` : "Age not set"} · you: {relationship.replace("_", " ")}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {s!.is_junior && <Badge tone="info">Junior</Badge>}
                  <Badge tone={s!.status === "active" ? "success" : "neutral"}>{s!.status}</Badge>
                  <StageBadge stage={s!.nusa_stage} />
                </div>
                <p className="mt-4 flex items-center gap-2 border-t border-mist pt-3 text-sm text-slate">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                  {nb ? `Next lesson ${formatDateTime(nb.starts_at, { weekday: "short" })}` : "No upcoming lessons"}
                </p>
                {s!.status === "active" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ButtonLink href={`/parent/progress?student=${s!.id}`} size="sm" variant="secondary">
                      Progress
                    </ButtonLink>
                    <ButtonLink href={`/parent/practice?student=${s!.id}`} size="sm" variant="ghost">
                      Practice
                    </ButtonLink>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
