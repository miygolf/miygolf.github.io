import Link from "next/link";
import { ChevronLeft, ChevronRight, GraduationCap, Plus, Search, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { listCoachOptions } from "@/features/coaches/queries";
import { listLocationOptions } from "@/features/locations/queries";
import { can } from "@/lib/auth/access";
import type { StaffPageProps } from "@/lib/auth/staff";
import { formatDate } from "@/lib/utils";
import { removeCoachAction, unlinkGuardianAction, withdrawStudentConsentAction, eraseStudentAction } from "./actions";
import { CONSENT_LABEL, LEVEL_LABEL, METHOD_LABEL, STATUS_LABEL, STATUS_TONE, ageFrom } from "./constants";
import { AssignCoachForm, EditStudentForm, LinkGuardianForm, NewStudentForm, StatusForm } from "./forms";
import { StudentPackagesCard } from "@/features/finance/staff-pages";
import { PAGE_SIZE, getStudent, listStudents, type StudentFilters } from "./queries";

const fullName = (s: { first_name: string; last_name: string }) => `${s.first_name} ${s.last_name}`.trim();

export async function StudentsListPage({ access, base, filters }: StaffPageProps & { filters: StudentFilters }) {
  const [{ rows, count, page, error }, locations] = await Promise.all([listStudents(filters), listLocationOptions()]);
  const canManage = can(access, "students.manage");
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const qs = (p: number) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v && k !== "page") u.set(k, v);
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return s ? `?${s}` : "";
  };
  const add = canManage ? (
    <ButtonLink href={`${base}/students/new`}>
      <Plus className="h-4 w-4" /> Add student
    </ButtonLink>
  ) : undefined;
  const filtered = Boolean(filters.q || filters.status || filters.location || filters.type);

  return (
    <>
      <PageHeader
        eyebrow="Students"
        title="Students"
        description="Every golfer at the academy — adults and juniors, with or without their own login."
        actions={add}
      />
      <form className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto]" role="search">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" aria-hidden="true" />
          <Input name="q" defaultValue={filters.q} placeholder="Search name or email" aria-label="Search students" className="pl-9" />
        </div>
        <div className="grid grid-cols-3 gap-2 sm:contents">
          <Select name="status" defaultValue={filters.status ?? ""} aria-label="Status" className="sm:w-36">
            <option value="">Current</option>
            <option value="active">Active</option>
            <option value="prospect">Prospect</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
            <option value="all">All</option>
          </Select>
          <Select name="type" defaultValue={filters.type ?? ""} aria-label="Adult or junior" className="sm:w-32">
            <option value="">All ages</option>
            <option value="adult">Adults</option>
            <option value="junior">Juniors</option>
          </Select>
          <Select name="location" defaultValue={filters.location ?? ""} aria-label="Home location" className="sm:w-44">
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>

      {error && <Alert tone="danger">Could not load students: {error}</Alert>}
      <Card>
        {rows.length === 0 && !error ? (
          <EmptyState
            icon={GraduationCap}
            title={filtered ? "No students match" : "No students yet"}
            description={
              filtered
                ? "Try a different search or filter."
                : "Students appear here when they sign up, when a parent registers a junior, or when you add them."
            }
            action={filtered ? undefined : add}
          />
        ) : (
          <>
            <ul className="divide-y divide-mist md:hidden">
              {rows.map((s) => {
                const coach = s.student_coaches.find((c) => c.is_primary)?.coaches?.display_name;
                const age = ageFrom(s.date_of_birth);
                return (
                  <li key={s.id}>
                    <Link href={`${base}/students/${s.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-paper/60">
                      <Avatar name={fullName(s)} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{fullName(s)}</p>
                        <p className="truncate text-xs text-slate">
                          {[s.is_junior ? `Junior${age !== null ? `, ${age}` : ""}` : "Adult", LEVEL_LABEL[s.experience_level], coach].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {s.status !== "active" && <Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge>}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Student</TH>
                    <TH>Age</TH>
                    <TH>Level</TH>
                    <TH>Home location</TH>
                    <TH>Main coach</TH>
                    <TH>Status</TH>
                  </tr>
                </THead>
                <tbody>
                  {rows.map((s) => {
                    const age = ageFrom(s.date_of_birth);
                    return (
                      <TR key={s.id}>
                        <TD>
                          <Link href={`${base}/students/${s.id}`} className="font-medium hover:underline">
                            {fullName(s)}
                          </Link>
                          <p className="text-xs text-slate">{s.profiles?.email ?? s.contact_email ?? (s.profile_id ? "" : "No app login")}</p>
                        </TD>
                        <TD className="whitespace-nowrap">
                          {age ?? "—"} {s.is_junior && <Badge className="ml-1">Junior</Badge>}
                        </TD>
                        <TD>{LEVEL_LABEL[s.experience_level]}</TD>
                        <TD>{s.locations?.name ?? <span className="text-slate">—</span>}</TD>
                        <TD>{s.student_coaches.find((c) => c.is_primary)?.coaches?.display_name ?? <span className="text-slate">—</span>}</TD>
                        <TD>
                          <Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          </>
        )}
      </Card>
      <div className="mt-3 flex items-center justify-between text-sm text-slate">
        <span>
          {count} student{count === 1 ? "" : "s"}
        </span>
        {pages > 1 && (
          <div className="flex items-center gap-2">
            {page > 1 && (
              <ButtonLink href={`${base}/students${qs(page - 1)}`} size="sm" variant="secondary" aria-label="Previous page">
                <ChevronLeft className="h-4 w-4" />
              </ButtonLink>
            )}
            <span>
              Page {page} of {pages}
            </span>
            {page < pages && (
              <ButtonLink href={`${base}/students${qs(page + 1)}`} size="sm" variant="secondary" aria-label="Next page">
                <ChevronRight className="h-4 w-4" />
              </ButtonLink>
            )}
          </div>
        )}
      </div>
    </>
  );
}

export async function NewStudentPage({ base }: StaffPageProps) {
  const locations = (await listLocationOptions()).filter((l) => l.is_active);
  return (
    <>
      <BackLink href={`${base}/students`} label="Students" />
      <PageHeader
        eyebrow="Students"
        title="Add a student"
        description="For walk-ins and golfers without an app login. Students who sign up themselves, and juniors registered by a parent, appear automatically."
      />
      <Card>
        <CardBody className="py-6">
          <NewStudentForm base={base} locations={locations} />
        </CardBody>
      </Card>
    </>
  );
}

export async function StudentDetailPage({ access, base, id, created }: StaffPageProps & { id: string; created?: boolean }) {
  const [data, locations, coachOptions] = await Promise.all([getStudent(id), listLocationOptions(), listCoachOptions()]);
  if (!data) {
    return (
      <>
        <BackLink href={`${base}/students`} label="Students" />
        <Card>
          <EmptyState icon={GraduationCap} title="Student not found" />
        </Card>
      </>
    );
  }
  const { student: s, guardians, coaches, consents } = data;
  const canManage = can(access, "students.manage");
  const age = ageFrom(s.date_of_birth);
  const assigned = new Set(coaches.map((c) => c.coach_id));
  const activeConsent = (type: string) => consents.some((c) => c.consent_type === type && !c.withdrawn_at);
  const hasPrivacyConsent = activeConsent("pdpa_processing") || activeConsent("guardian_consent");

  return (
    <>
      <BackLink href={`${base}/students`} label="Students" />
      <PageHeader
        eyebrow={s.is_junior ? "Junior student" : "Student"}
        title={fullName(s)}
        description={[
          age !== null ? `${age} years old` : null,
          LEVEL_LABEL[s.experience_level],
          s.profiles?.email ?? (s.profile_id ? null : "No app login"),
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge>
            {can(access, "coaching.view_all") && (
              <ButtonLink href={`${base}/students/${s.id}/coaching`} size="sm" variant="secondary">
                Coaching record
              </ButtonLink>
            )}
          </>
        }
      />
      {created && (
        <Alert tone="success" className="mb-6">
          Student added and consent recorded. Assign a coach next{s.is_junior ? ", and link the parent's account if they have one" : ""}.
        </Alert>
      )}
      {!hasPrivacyConsent && (
        <Alert tone="warning" className="mb-6">
          No current PDPA consent on record for this student. Obtain consent before collecting more data.
        </Alert>
      )}
      {s.is_junior && guardians.length === 0 && (
        <Alert tone="info" className="mb-6">
          Junior without a linked parent account. Link the parent below once they have signed up as Parent / Guardian.
        </Alert>
      )}

      <div className="grid gap-6 2xl:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
        <Card>
          <CardHeader title="Profile" description={canManage ? undefined : "View only."} />
          <CardBody className="py-5">
            <EditStudentForm student={s} locations={locations} readOnly={!canManage} />
          </CardBody>
        </Card>
        <div className="space-y-6">
          {can(access, "packages.view") && <StudentPackagesCard base={base} studentId={s.id} />}
          {canManage && (
            <Card>
              <CardHeader title="Status" description="Archived students are hidden from lists; their history is kept." />
              <CardBody>
                <StatusForm studentId={s.id} status={s.status} />
                {s.archived_at && <p className="mt-2 text-xs text-slate">Archived on {formatDate(s.archived_at)}.</p>}
                {s.anonymised_at ? (
                  <p className="mt-2 text-xs text-slate" data-testid="erased">Personal data erased on {formatDate(s.anonymised_at)}.</p>
                ) : (
                  s.status === "archived" &&
                  can(access, "users.manage") && (
                    <ConfirmAction
                      className="mt-4"
                      trigger="Erase data"
                      triggerVariant="danger"
                      title="Erase this student's data?"
                      description="Name, birth date, contacts, medical notes, coaching notes, assessments, drills, videos and their own login are deleted for good. Lesson, package and payment history stays as “Former student”. This cannot be undone."
                      confirmLabel="Erase for good"
                      confirmVariant="danger"
                      action={eraseStudentAction}
                      hidden={{ student_id: s.id }}
                    />
                  )
                )}
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Coaches" />
            <CardBody className="space-y-4">
              {coaches.length === 0 ? (
                <p className="text-sm text-slate">No coach assigned.</p>
              ) : (
                <ul className="divide-y divide-mist rounded-xl border border-mist">
                  {coaches.map((c) => (
                    <li key={c.coach_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                      <Link href={`${base}/coaches/${c.coach_id}`} className="min-w-0 flex-1 text-sm font-medium hover:underline">
                        {c.coaches?.display_name}
                      </Link>
                      {c.is_primary && <Badge tone="silver">Main coach</Badge>}
                      {!c.coaches?.is_active && <Badge>Inactive</Badge>}
                      {canManage && (
                        <ConfirmAction
                          trigger="Remove"
                          triggerVariant="ghost"
                          title={`Remove ${c.coaches?.display_name}?`}
                          description="The coach will no longer see this student's private details."
                          confirmLabel="Remove"
                          confirmVariant="danger"
                          action={removeCoachAction}
                          hidden={{ student_id: s.id, coach_id: c.coach_id }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {canManage && (
                <AssignCoachForm
                  studentId={s.id}
                  coaches={coachOptions.filter((c) => !assigned.has(c.id))}
                  hasPrimary={coaches.some((c) => c.is_primary)}
                />
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Parents & guardians" description="Linked accounts can see this student and book for them." />
            <CardBody className="space-y-4">
              {guardians.length === 0 ? (
                <p className="text-sm text-slate">No guardian account linked.</p>
              ) : (
                <ul className="divide-y divide-mist rounded-xl border border-mist">
                  {guardians.map((g) => (
                    <li key={g.parent_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{g.parents?.profiles?.full_name || g.parents?.profiles?.email}</p>
                        <p className="text-xs text-slate">
                          {g.relationship} · {[g.parents?.profiles?.email, g.parents?.profiles?.phone].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {!g.can_book && <Badge>Cannot book</Badge>}
                      {canManage && (
                        <ConfirmAction
                          trigger="Unlink"
                          triggerVariant="ghost"
                          title="Unlink this guardian?"
                          description="They will no longer see or book for this student."
                          confirmLabel="Unlink"
                          confirmVariant="danger"
                          action={unlinkGuardianAction}
                          hidden={{ student_id: s.id, parent_id: g.parent_id }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {canManage && <LinkGuardianForm studentId={s.id} />}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Consent record" description="PDPA history. Kept even after withdrawal." />
            <CardBody>
              {consents.length === 0 ? (
                <p className="text-sm text-slate">No consent on record.</p>
              ) : (
                <ul className="space-y-3">
                  {consents.map((c) => (
                    <li key={c.id} className="flex items-start gap-3 text-sm">
                      <ShieldCheck className={c.withdrawn_at ? "mt-0.5 h-4 w-4 text-silver" : "mt-0.5 h-4 w-4 text-success"} aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">
                          {CONSENT_LABEL[c.consent_type] ?? c.consent_type}{" "}
                          {c.withdrawn_at && <Badge className="ml-1">Withdrawn {formatDate(c.withdrawn_at)}</Badge>}
                        </p>
                        <p className="text-xs text-slate">
                          {formatDate(c.granted_at)} · {METHOD_LABEL[c.consent_method] ?? c.consent_method}
                          {c.given_by_name ? ` · given by ${c.given_by_name}` : ""} · notice v{c.policy_version}
                        </p>
                      </div>
                      {canManage && !c.withdrawn_at && !c.profile_id && (
                        <ConfirmAction
                          trigger="Withdraw"
                          triggerVariant="ghost"
                          title="Record withdrawal?"
                          description="Use this when the person tells the academy they withdraw this consent. The record is kept with the withdrawal date."
                          confirmLabel="Record withdrawal"
                          confirmVariant="danger"
                          action={withdrawStudentConsentAction}
                          hidden={{ id: c.id }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
          <p className="text-xs text-slate">Added {formatDate(s.created_at)}.</p>
        </div>
      </div>
    </>
  );
}
