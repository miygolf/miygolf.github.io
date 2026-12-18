import Link from "next/link";
import { Clock, Dumbbell, MapPin, UserPlus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { can } from "@/lib/auth/access";
import type { StaffPageProps } from "@/lib/auth/staff";
import { removeCoachAction, removeCoachLocationAction, setPrimaryLocationAction } from "./actions";
import { AddCoachLocationForm, CoachForm, CoachPricesForm } from "./forms";
import { getCoach, listCoaches } from "./queries";

export async function CoachesListPage({ access, base }: StaffPageProps) {
  const { rows, error } = await listCoaches();
  const canInvite = can(access, "users.manage");
  const invite = canInvite ? (
    <ButtonLink href={`${base}/users`} variant="secondary">
      <UserPlus className="h-4 w-4" /> Invite a coach
    </ButtonLink>
  ) : undefined;
  return (
    <>
      <PageHeader
        eyebrow="Coaches"
        title="Coaches"
        description="Coach profiles, where each coach teaches, and how many students they look after."
        actions={invite}
      />
      {error && <Alert tone="danger">Could not load coaches: {error}</Alert>}
      {!error && rows.length === 0 && (
        <Card>
          <EmptyState
            icon={Dumbbell}
            title="No coaches yet"
            description="Invite a coach from Users & roles with the Coach role. Their coach profile appears here automatically."
            action={invite}
          />
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((c) => {
          const students = c.student_coaches[0]?.count ?? 0;
          return (
            <Link key={c.id} href={`${base}/coaches/${c.id}`} className="group">
              <Card className="h-full p-5 transition group-hover:border-silver group-hover:shadow-[var(--shadow-pop)]">
                <div className="flex items-start gap-3">
                  <Avatar name={c.display_name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{c.display_name}</p>
                    <p className="truncate text-sm text-slate">{c.title || c.profiles?.email || "Coach"}</p>
                  </div>
                  {!c.is_active ? <Badge>Inactive</Badge> : c.profiles?.status === "suspended" ? <Badge tone="danger">Suspended</Badge> : null}
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {c.coach_locations.length === 0 ? (
                    <Badge tone="warning">No location yet</Badge>
                  ) : (
                    c.coach_locations.map((l) => (
                      <Badge key={l.location_id} tone={l.is_primary ? "silver" : "neutral"}>
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        {l.locations?.name}
                      </Badge>
                    ))
                  )}
                </div>
                <p className="mt-3 text-sm text-slate">
                  <span className="font-semibold tabular-nums text-ink">{students}</span> student{students === 1 ? "" : "s"} ·{" "}
                  {c.auto_booking_enabled ? "auto booking" : "approves bookings"}
                </p>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}

export async function CoachDetailPage({ access, base, id }: StaffPageProps & { id: string; created?: boolean }) {
  const data = await getCoach(id);
  if (!data) {
    return (
      <>
        <BackLink href={`${base}/coaches`} label="Coaches" />
        <Card>
          <EmptyState icon={Dumbbell} title="Coach not found" />
        </Card>
      </>
    );
  }
  const { coach: c, links, locations, students, programmes, prices } = data;
  const canManage = can(access, "coaches.manage");
  const canStudents = can(access, "students.view");
  const linked = new Set(links.map((l) => l.location_id));
  const options = locations.filter((l) => !linked.has(l.id) && l.is_active);

  return (
    <>
      <BackLink href={`${base}/coaches`} label="Coaches" />
      <PageHeader
        eyebrow="Coach"
        title={c.display_name}
        description={[c.title, c.profiles?.email, c.profiles?.phone].filter(Boolean).join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            {c.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
            <ButtonLink href={`${base}/coaches/${c.id}/availability`} variant="secondary" size="sm">
              <Clock className="h-4 w-4" /> Availability & time off
            </ButtonLink>
          </div>
        }
      />
      {!canManage && (
        <Alert tone="info" className="mb-6">
          View only. Ask the Super Admin for the “Manage coaches” permission to make changes.
        </Alert>
      )}
      {links.length === 0 && (
        <Alert tone="warning" className="mb-6">
          This coach has no location yet, so they cannot be booked. Add at least one location.
        </Alert>
      )}
      <div className="grid gap-6 2xl:grid-cols-[1fr_1.3fr] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Locations" description="Where this coach teaches. The home base is shown first to students." />
            <CardBody className="space-y-4">
              {links.length > 0 && (
                <ul className="divide-y divide-mist rounded-xl border border-mist">
                  {links
                    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
                    .map((l) => (
                      <li key={l.location_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                        <MapPin className="h-4 w-4 text-silver" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">{l.locations?.name}</p>
                          <p className="text-xs text-slate">{l.locations?.city}</p>
                        </div>
                        {l.is_primary && <Badge tone="silver">Home base</Badge>}
                        {!l.locations?.is_active && <Badge>Closed</Badge>}
                        {canManage && !l.is_primary && (
                          <ConfirmAction
                            confirm={false}
                            trigger="Make home base"
                            triggerVariant="ghost"
                            action={setPrimaryLocationAction}
                            hidden={{ coach_id: c.id, location_id: l.location_id }}
                          />
                        )}
                        {canManage && (
                          <ConfirmAction
                            trigger="Remove"
                            triggerVariant="ghost"
                            title={`Remove ${c.display_name} from ${l.locations?.name}?`}
                            description="Their weekly availability at this location is removed too. Not allowed while they have upcoming lessons there."
                            confirmLabel="Remove"
                            confirmVariant="danger"
                            action={removeCoachLocationAction}
                            hidden={{ coach_id: c.id, location_id: l.location_id }}
                          />
                        )}
                      </li>
                    ))}
                </ul>
              )}
              {canManage && <AddCoachLocationForm coachId={c.id} options={options} />}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Lesson prices" description="This coach's own price for a private (1-to-1) lesson. Group lessons (adult, junior, corporate) always use the academy price. Leave blank to use the normal price." />
            <CardBody>
              <CoachPricesForm coachId={c.id} programmes={programmes} prices={prices} readOnly={!canManage} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Students" description="Assigned on each student's page." />
            <CardBody>
              {students.length === 0 ? (
                <p className="text-sm text-slate">No students assigned yet.</p>
              ) : (
                <ul className="space-y-2">
                  {students.map(({ is_primary, students: s }) => (
                    <li key={s!.id} className="flex items-center justify-between gap-3 text-sm">
                      {canStudents ? (
                        <Link href={`${base}/students/${s!.id}`} className="font-medium hover:underline">
                          {s!.first_name} {s!.last_name}
                        </Link>
                      ) : (
                        <span className="font-medium">
                          {s!.first_name} {s!.last_name}
                        </span>
                      )}
                      <span className="flex gap-1.5">
                        {s!.is_junior && <Badge>Junior</Badge>}
                        {is_primary && <Badge tone="silver">Main coach</Badge>}
                        {s!.status !== "active" && <Badge>{s!.status}</Badge>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
        <Card className="2xl:order-first">
          <CardHeader title="Profile" description="What students see when they choose a coach." />
          <CardBody className="py-5">
            <CoachForm coach={c} readOnly={!canManage} />
            {canManage && c.is_active && (
              <div className="mt-6 border-t border-mist pt-4">
                <ConfirmAction
                  trigger="Remove coach"
                  triggerVariant="ghost"
                  title={`Remove ${c.display_name}?`}
                  description="The coach no longer appears for booking and is hidden from lists. Past lessons, notes and earnings are kept. You can switch them back on later with the Active box."
                  confirmLabel="Remove"
                  confirmVariant="danger"
                  action={removeCoachAction}
                  hidden={{ id: c.id }}
                />
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
