import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList, Dumbbell, Flag, MessageSquareText, Plus, Target, UsersRound, Video } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { JourneyRail, StageBadge } from "@/features/journey/stage-badge";
import { can } from "@/lib/auth/access";
import type { Access } from "@/lib/auth/types";
import { academyDayRange, cn, formatDate, formatDateTime } from "@/lib/utils";
import {
  cancelAssignmentAction,
  deleteAssessmentAction,
  deleteMilestoneAction,
  deleteNoteAction,
  deletePracticeLogAction,
  milestoneAchievedAction,
} from "./actions";
import {
  AssessmentView,
  Disclosure,
  DrillFacts,
  DrillStatus,
  NoteView,
  TabNav,
  TextBlock,
  assessmentTitle,
} from "./components";
import { COACHING_TABS, DIFFICULTY, DRILL_CATEGORIES, STAGES, cameraLabel, categoryLabel, stageName, type CoachingTab } from "./constants";
import {
  AssessmentForm,
  AssignDrillForm,
  AssignmentEditForm,
  ConsentForm,
  DrillForm,
  MilestoneForm,
  NoteForm,
  PracticeForm,
  ReviewForm,
  StaffConsentForm,
  StageForm,
  VideoFeedbackForm,
} from "./forms";
import {
  activeCoaches,
  assessmentsFor,
  assignmentsFor,
  coachStudents,
  consentFor,
  drillList,
  familyKids,
  familyProfiles,
  getDrill,
  lessonsFor,
  maxUploadMb,
  milestonesFor,
  notesFor,
  studentCoaches,
  studentHead,
  videosFor,
  type AssignmentRow,
  type DrillRow,
  type Kid,
  type MilestoneRow,
  type VideoRow,
} from "./queries";
import { DeleteVideoButton, VideoPlayer, VideoUploader } from "./video";
import { aiDraftUsage } from "./ai-actions";
import { BRAND } from "@/lib/brand";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fullName = (s: { first_name: string; last_name: string }) => `${s.first_name} ${s.last_name}`.trim();
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0)} MB`;

// =============================================================================
// Coach: my students
// =============================================================================
export async function CoachStudentsPage({ coachId, sp }: { coachId: string; sp: SP }) {
  const { rows, error } = await coachStudents(coachId);
  const q = (one(sp, "q") ?? "").trim().toLowerCase();
  const list = q ? rows.filter((s) => fullName(s).toLowerCase().includes(q)) : rows;
  const review = rows.reduce((t, s) => t + s.toReview, 0);
  return (
    <>
      <PageHeader
        eyebrow="Coaching"
        title="My students"
        description="Lesson notes, assessments, milestones, drills and swing videos for each student you teach."
        actions={
          <ButtonLink href="/coach/drills" variant="secondary">
            <Dumbbell className="h-4 w-4" /> Drill library
          </ButtonLink>
        }
      />
      {error && <Alert tone="danger" className="mb-6">Could not load: {error}</Alert>}
      {review > 0 && (
        <Alert tone="info" className="mb-6" title={`${review} drill${review === 1 ? "" : "s"} waiting for your review`}>
          Open the student, then the Drills tab.
        </Alert>
      )}
      <form className="mb-4 flex gap-2" role="search">
        <input
          name="q"
          defaultValue={one(sp, "q") ?? ""}
          placeholder="Search by name"
          aria-label="Search students"
          className="h-11 w-full max-w-sm rounded-xl border border-mist bg-white px-3.5 text-[0.95rem] focus:border-ink focus:outline-none"
        />
      </form>
      {list.length === 0 ? (
        <Card>
          <EmptyState icon={UsersRound} title={q ? "No student matches" : "No students yet"} description="Students appear here once they are assigned to you or book a lesson with you." />
        </Card>
      ) : (
        <Card>
          <ul className="divide-y divide-mist">
            {list.map((s) => (
              <li key={s.id}>
                <Link href={`/coach/students/${s.id}`} className="flex items-center gap-3 px-5 py-3.5 hover:bg-paper">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {fullName(s)}
                      {s.is_junior && <Badge>Junior</Badge>}
                      {s.primary && <Badge tone="dark">Primary</Badge>}
                      {s.status !== "active" && <Badge>{s.status}</Badge>}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate">
                      {stageName(s.nusa_stage)}
                      {s.handicap !== null ? ` · HCP ${s.handicap}` : ""}
                      {s.lastNote ? ` · last notes ${formatDate(s.lastNote)}` : " · no notes yet"}
                      {s.openDrills ? ` · ${s.openDrills} open drill${s.openDrills === 1 ? "" : "s"}` : ""}
                    </p>
                  </div>
                  {s.toReview > 0 && <Badge tone="success">{s.toReview} to review</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

// =============================================================================
// One student's coaching record (coach, or staff with coaching.view_all)
// =============================================================================
export async function StudentCoachingPage({
  access,
  studentId,
  mode,
  href,
  back,
  sp,
}: {
  access: Access;
  studentId: string;
  mode: "coach" | "staff";
  /** This page's own path (tabs are added as ?tab=). */
  href: string;
  back: { href: string; label: string };
  sp: SP;
}) {
  const student = await studentHead(studentId);
  if (!student) notFound();
  const manage = can(access, "coaching.manage");
  const canEdit = mode === "coach" ? true : manage;
  const myCoach = access.coach_id;
  const ownsRecord = (coachId: string) => manage || (myCoach !== null && coachId === myCoach);
  const tab = (COACHING_TABS.some((t) => t.key === one(sp, "tab")) ? one(sp, "tab") : "notes") as CoachingTab;
  const today = academyDayRange().ymd;
  const bookingId = GUID.test(one(sp, "booking") ?? "") ? one(sp, "booking") : undefined;

  const [coaches, lessons, notes, assessments, milestones, assignments, videos, consent] = await Promise.all([
    studentCoaches(studentId),
    lessonsFor(studentId, mode === "coach" && !manage ? (myCoach ?? undefined) : undefined),
    notesFor(studentId),
    assessmentsFor(studentId),
    milestonesFor(studentId),
    assignmentsFor(studentId),
    videosFor(studentId),
    consentFor([studentId]),
  ]);
  const staffCoaches = mode === "staff" && canEdit ? (await activeCoaches()).map((c) => ({ ...c, primary: coaches.some((x) => x.id === c.id && x.primary) })) : undefined;
  const lessonOpts = lessons.map((l) => ({ id: l.id, starts_at: l.starts_at, coach: l.coach, programme: l.programme }));
  const noted = new Set(notes.rows.map((n) => n.booking_id).filter(Boolean));
  const freeLessons = lessonOpts.filter((l) => !noted.has(l.id));
  const toReview = assignments.rows.filter((a) => a.status === "completed").length;
  const tabs = COACHING_TABS.map((t) => ({
    ...t,
    count:
      t.key === "notes" ? notes.rows.length
      : t.key === "assessments" ? assessments.rows.length
      : t.key === "milestones" ? milestones.rows.length
      : t.key === "drills" ? assignments.rows.filter((a) => ["assigned", "in_progress", "completed"].includes(a.status)).length
      : videos.rows.length,
  }));

  return (
    <>
      <BackLink href={back.href} label={back.label} />
      <PageHeader
        eyebrow={mode === "coach" ? "My student" : "Coaching record"}
        title={fullName(student)}
        description={
          <>
            {student.is_junior ? "Junior · " : ""}
            {student.experience_level ? `${student.experience_level} · ` : ""}
            {student.handicap !== null ? `Handicap ${student.handicap} · ` : ""}
            {coaches.length ? coaches.map((c) => `${c.name}${c.primary ? " (primary)" : ""}`).join(", ") : "No coach assigned"}
          </>
        }
      />
      <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_18rem]">
        <Card>
          <CardBody>
            <JourneyRail current={student.nusa_stage} />
            {student.stage_changed_at && <p className="mt-3 text-xs text-slate">Stage set {formatDate(student.stage_changed_at)}</p>}
          </CardBody>
        </Card>
        {canEdit ? (
          <Card>
            <CardBody>
              <StageForm studentId={studentId} stage={student.nusa_stage} />
              <p className="mt-2 text-xs text-slate">Moving up notifies the student.</p>
            </CardBody>
          </Card>
        ) : (
          <Alert tone="info">You can view this record. Editing needs the “Manage coaching records” permission.</Alert>
        )}
      </div>
      {student.goals && (
        <Card className="mb-6">
          <CardBody>
            <TextBlock label="Student's goals" text={student.goals} />
          </CardBody>
        </Card>
      )}
      {toReview > 0 && tab !== "drills" && (
        <Alert tone="info" className="mb-6">
          {toReview} drill{toReview === 1 ? " is" : "s are"} done and waiting for review —{" "}
          <Link className="underline" href={`${href}?tab=drills`}>
            open Drills
          </Link>
          .
        </Alert>
      )}
      <TabNav href={href} tabs={tabs} current={tab} />

      {tab === "notes" && (
        <section className="space-y-4">
          {canEdit && (
            <Disclosure summary={<span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> Write lesson notes</span>} open={Boolean(bookingId) || notes.rows.length === 0}>
              <NoteForm
                studentId={studentId}
                lessons={bookingId ? lessonOpts.filter((l) => l.id === bookingId || !noted.has(l.id)) : freeLessons}
                coaches={staffCoaches}
                stage={student.nusa_stage}
                today={today}
                bookingId={bookingId && !noted.has(bookingId) ? bookingId : undefined}
              />
            </Disclosure>
          )}
          {bookingId && noted.has(bookingId) && <Alert tone="info">This lesson already has notes — they are below.</Alert>}
          {notes.error && <Alert tone="danger">Could not load notes: {notes.error}</Alert>}
          {notes.rows.length === 0 && !canEdit && (
            <Card>
              <EmptyState icon={MessageSquareText} title="No lesson notes yet" />
            </Card>
          )}
          {notes.rows.map((n) => (
            <Card key={n.id} className={cn(bookingId && n.booking_id === bookingId && "ring-2 ring-ink")}>
              <CardHeader
                title={`Lesson ${formatDate(n.lesson_date)}`}
                description={n.published_at ? `Shared ${formatDateTime(n.published_at)}` : "Draft — only coaches can see it"}
                action={n.published_at ? <Badge tone="success">Shared</Badge> : <Badge tone="warning">Draft</Badge>}
              />
              <CardBody className="space-y-4">
                <NoteView n={n} showPrivate />
                {canEdit && ownsRecord(n.coach_id) && (
                  <div className="space-y-3">
                    <Disclosure summary="Edit notes">
                      <NoteForm studentId={studentId} note={n} lessons={lessonOpts.filter((l) => l.id === n.booking_id || !noted.has(l.id))} stage={n.stage} today={today} />
                    </Disclosure>
                    {(!n.published_at || manage) && (
                      <ConfirmAction
                        trigger="Delete"
                        triggerVariant="ghost"
                        title="Delete these lesson notes?"
                        description={n.published_at ? "They are shared — the student will no longer see them." : "This draft is removed."}
                        confirmLabel="Delete"
                        confirmVariant="danger"
                        action={deleteNoteAction}
                        hidden={{ id: n.id }}
                      />
                    )}
                  </div>
                )}
              </CardBody>
            </Card>
          ))}
        </section>
      )}

      {tab === "assessments" && (
        <section className="space-y-4">
          {canEdit && (
            <Disclosure summary={<span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> New assessment</span>} open={assessments.rows.length === 0}>
              <AssessmentForm studentId={studentId} lessons={lessonOpts} coaches={staffCoaches} stage={student.nusa_stage} today={today} />
            </Disclosure>
          )}
          {assessments.error && <Alert tone="danger">Could not load assessments: {assessments.error}</Alert>}
          {assessments.rows.length === 0 && !canEdit && (
            <Card>
              <EmptyState icon={ClipboardList} title="No assessments yet" />
            </Card>
          )}
          {assessments.rows.map((a) => (
            <Card key={a.id}>
              <CardHeader
                title={assessmentTitle(a)}
                description={a.shared_at ? `Shared ${formatDateTime(a.shared_at)}` : "Not shared yet"}
                action={a.shared_at ? <Badge tone="success">Shared</Badge> : <Badge tone="warning">Draft</Badge>}
              />
              <CardBody className="space-y-4">
                <AssessmentView a={a} />
                {canEdit && ownsRecord(a.coach_id) && (
                  <div className="space-y-3">
                    <Disclosure summary="Edit assessment">
                      <AssessmentForm studentId={studentId} a={a} lessons={lessonOpts} stage={a.stage} today={today} />
                    </Disclosure>
                    {(!a.shared_at || manage) && (
                      <ConfirmAction
                        trigger="Delete"
                        triggerVariant="ghost"
                        title="Delete this assessment?"
                        confirmLabel="Delete"
                        confirmVariant="danger"
                        action={deleteAssessmentAction}
                        hidden={{ id: a.id }}
                      />
                    )}
                  </div>
                )}
              </CardBody>
            </Card>
          ))}
        </section>
      )}

      {tab === "milestones" && (
        <section className="space-y-4">
          {canEdit && (
            <Disclosure summary={<span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> Add a milestone</span>} open={milestones.rows.length === 0}>
              <MilestoneForm studentId={studentId} stage={student.nusa_stage} />
            </Disclosure>
          )}
          <MilestoneList rows={milestones.rows} edit={canEdit ? { studentId, manage } : undefined} />
        </section>
      )}

      {tab === "drills" && (
        <DrillsTab
          access={access}
          studentId={studentId}
          active={student.status === "active"}
          canEdit={canEdit}
          ownsRecord={ownsRecord}
          rows={assignments.rows}
          error={assignments.error}
          lessons={lessonOpts}
          coaches={staffCoaches}
          today={today}
        />
      )}

      {tab === "videos" && (
        <VideosTab
          access={access}
          studentId={studentId}
          studentName={student.first_name}
          canCoach={canEdit}
          consent={consent.has(studentId)}
          rows={videos.rows}
          error={videos.error}
          lessons={lessonOpts.map((l) => ({ id: l.id, label: `${formatDateTime(l.starts_at, { weekday: "short" })} · ${l.programme}` }))}
          today={today}
        />
      )}
    </>
  );
}

function MilestoneList({ rows, edit }: { rows: MilestoneRow[]; edit?: { studentId: string; manage: boolean } }) {
  if (rows.length === 0) {
    return (
      <Card>
        <EmptyState icon={Flag} title="No milestones yet" description={`Milestones are the goals your coach sets along the ${BRAND.journey}.`} />
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {STAGES.map((st) => {
        const list = rows.filter((m) => m.stage === st.key);
        if (list.length === 0) return null;
        return (
          <Card key={st.key}>
            <CardHeader title={<StageBadge stage={st.key} />} description={`${list.filter((m) => m.achieved_at).length} of ${list.length} reached`} />
            <ul className="divide-y divide-mist">
              {list.map((m) => (
                <li key={m.id} className="space-y-2 px-5 py-3.5">
                  <div className="flex items-start gap-3">
                    <span
                      className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[0.65rem]", m.achieved_at ? "border-ink bg-ink text-white" : "border-silver")}
                      aria-hidden="true"
                    >
                      {m.achieved_at ? "✓" : ""}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-sm font-medium", m.achieved_at && "text-slate line-through decoration-silver")}>{m.title}</p>
                      {m.description && <p className="mt-0.5 text-sm text-slate">{m.description}</p>}
                      <p className="mt-0.5 text-xs text-slate">
                        {m.achieved_at ? `Reached ${formatDate(m.achieved_at)}` : m.target_date ? `Target ${formatDate(m.target_date)}` : "No target date"}
                      </p>
                    </div>
                  </div>
                  {edit && (
                    <div className="flex flex-wrap gap-2 pl-8">
                      <ConfirmAction
                        confirm={false}
                        trigger={m.achieved_at ? "Mark not reached" : "Mark reached"}
                        triggerVariant={m.achieved_at ? "ghost" : "secondary"}
                        action={milestoneAchievedAction}
                        hidden={{ id: m.id, achieved: m.achieved_at ? "0" : "1" }}
                      />
                      {(!m.achieved_at || edit.manage) && (
                        <ConfirmAction
                          trigger="Delete"
                          triggerVariant="ghost"
                          title="Delete this milestone?"
                          confirmLabel="Delete"
                          confirmVariant="danger"
                          action={deleteMilestoneAction}
                          hidden={{ id: m.id }}
                        />
                      )}
                      {!m.achieved_at && (
                        <Disclosure summary="Edit" className="w-full">
                          <MilestoneForm studentId={edit.studentId} m={m} stage={m.stage} />
                        </Disclosure>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

async function DrillsTab({
  access,
  studentId,
  active,
  canEdit,
  ownsRecord,
  rows,
  error,
  lessons,
  coaches,
  today,
}: {
  access: Access;
  studentId: string;
  active: boolean;
  canEdit: boolean;
  ownsRecord: (coachId: string) => boolean;
  rows: AssignmentRow[];
  error: string | null;
  lessons: { id: string; starts_at: string; coach: string; programme: string }[];
  coaches?: { id: string; name: string; primary?: boolean }[];
  today: string;
}) {
  const drills = canEdit ? (await drillList({ activeOnly: true })).rows.filter((d) => d.is_library || d.created_by === access.user_id || can(access, "drills.manage")) : [];
  const open = rows.filter((a) => ["assigned", "in_progress", "completed"].includes(a.status));
  const closed = rows.filter((a) => !["assigned", "in_progress", "completed"].includes(a.status));
  const card = (a: AssignmentRow) => (
    <Card key={a.id}>
      <CardHeader title={a.drills?.title ?? "Drill"} description={<DrillFacts a={a} />} action={<DrillStatus status={a.status} />} />
      <CardBody className="space-y-4">
        <TextBlock label="Instructions" text={a.instructions} />
        {a.student_feedback && <TextBlock label={`Student's notes${a.student_rating ? ` · ${"★".repeat(a.student_rating)}` : ""}`} text={a.student_feedback} muted />}
        <TextBlock label="Coach review" text={a.coach_review} />
        {a.practice_logs.length > 0 && (
          <Disclosure summary={`Practice log (${a.practice_logs.length})`}>
            <ul className="space-y-2 text-sm">
              {a.practice_logs.map((l) => (
                <li key={l.id}>
                  <span className="font-medium">{formatDate(l.practised_on)}</span>
                  <span className="text-slate">
                    {l.repetitions !== null ? ` · ${l.repetitions} reps` : ""}
                    {l.duration_minutes !== null ? ` · ${l.duration_minutes} min` : ""}
                    {l.success_rate !== null ? ` · ${l.success_rate}% success` : ""}
                  </span>
                  {l.feedback && <p className="text-slate">{l.feedback}</p>}
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
        {canEdit && ownsRecord(a.coach_id) && a.status === "completed" && <ReviewForm id={a.id} />}
        {canEdit && ownsRecord(a.coach_id) && ["assigned", "in_progress"].includes(a.status) && (
          <div className="space-y-3">
            <Disclosure summary="Change instructions or due date">
              <AssignmentEditForm a={a} today={today} />
            </Disclosure>
            <ConfirmAction
              trigger="Cancel drill"
              triggerVariant="ghost"
              title="Cancel this drill?"
              description="The student can no longer log practice for it."
              confirmLabel="Cancel drill"
              confirmVariant="danger"
              action={cancelAssignmentAction}
              hidden={{ id: a.id }}
            />
          </div>
        )}
      </CardBody>
    </Card>
  );
  return (
    <section className="space-y-4">
      {canEdit && active && (
        <Disclosure summary={<span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> Assign a drill</span>} open={open.length === 0}>
          {drills.length === 0 ? (
            <p className="text-sm text-slate">
              No drills yet.{" "}
              <Link className="underline" href={access.coach_id ? "/coach/drills/new" : "/admin/drills/new"}>
                Add one
              </Link>
              .
            </p>
          ) : (
            <AssignDrillForm studentId={studentId} drills={drills} lessons={lessons} coaches={coaches} today={today} />
          )}
        </Disclosure>
      )}
      {error && <Alert tone="danger">Could not load drills: {error}</Alert>}
      {rows.length === 0 && (
        <Card>
          <EmptyState icon={Target} title="No drills assigned" />
        </Card>
      )}
      {open.map(card)}
      {closed.length > 0 && (
        <Disclosure summary={`Finished and cancelled (${closed.length})`}>
          <div className="space-y-4">{closed.map(card)}</div>
        </Disclosure>
      )}
    </section>
  );
}

async function VideosTab({
  access,
  studentId,
  studentName,
  canCoach,
  consent,
  rows,
  error,
  lessons,
  today,
}: {
  access: Access;
  studentId: string;
  studentName: string;
  canCoach: boolean;
  consent: boolean;
  rows: VideoRow[];
  error: string | null;
  lessons: { id: string; label: string }[];
  today: string;
}) {
  const [maxMb, family, ai] = await Promise.all([maxUploadMb(), familyProfiles(studentId), canCoach ? aiDraftUsage() : null]);
  const manage = can(access, "coaching.manage");
  return (
    <section className="space-y-4">
      {!consent && (
        <Card>
          <CardHeader title="Video consent needed" description={`${studentName} (or a parent for a junior) has not agreed to swing videos yet. They can agree in their app, or record consent given on paper, by email or in person.`} />
          {can(access, "students.manage") && (
            <CardBody>
              <StaffConsentForm studentId={studentId} />
            </CardBody>
          )}
        </Card>
      )}
      {consent && canCoach && (
        <Disclosure summary={<span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> Upload a swing video</span>} open={rows.length === 0}>
          <VideoUploader studentId={studentId} maxMb={maxMb} today={today} coach lessons={lessons} />
        </Disclosure>
      )}
      {error && <Alert tone="danger">Could not load videos: {error}</Alert>}
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={Video} title="No swing videos yet" />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((v) => {
            const familyUpload = v.uploaded_by !== null && family.has(v.uploaded_by);
            return (
              <Card key={v.id}>
                <CardBody className="space-y-3">
                  {v.status === "ready" ? (
                    <VideoPlayer path={v.storage_path} mime={v.mime_type} />
                  ) : (
                    <Alert tone="warning">Upload not finished.</Alert>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">{v.title ?? "Swing video"}</p>
                    {familyUpload ? <Badge>From the family</Badge> : !v.is_shared ? <Badge tone="warning">Coach only</Badge> : <Badge tone="success">Shared</Badge>}
                  </div>
                  <p className="text-xs text-slate">
                    {v.captured_on ? formatDate(v.captured_on) : formatDate(v.created_at)}
                    {v.camera_angle ? ` · ${cameraLabel(v.camera_angle)}` : ""}
                    {v.club ? ` · ${v.club}` : ""}
                    {v.duration_seconds ? ` · ${Number(v.duration_seconds).toFixed(0)} s` : ""}
                    {` · ${mb(Number(v.size_bytes))}`}
                  </p>
                  <TextBlock label="Coach feedback" text={v.coach_feedback} muted />
                  <TextBlock label="Technical observations" text={v.technical_observations} />
                  {canCoach && v.status === "ready" && (
                    <Disclosure summary={v.coach_feedback ? "Edit feedback" : "Give feedback"}>
                      <VideoFeedbackForm v={v} familyUpload={familyUpload} ai={ai} />
                    </Disclosure>
                  )}
                  {(manage || v.uploaded_by === access.user_id) && <DeleteVideoButton id={v.id} path={v.storage_path} />}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}

// =============================================================================
// Drill library (coach: library + own drills; staff with drills.manage: all)
// =============================================================================
export async function DrillLibraryPage({ access, base, sp }: { access: Access; base: string; sp: SP }) {
  const manage = can(access, "drills.manage");
  const { rows, error } = await drillList();
  const cat = DRILL_CATEGORIES.some((c) => c.key === one(sp, "category")) ? one(sp, "category") : undefined;
  const showRetired = one(sp, "retired") === "1";
  const visible = rows.filter((d) => (showRetired || d.is_active) && (!cat || d.category === cat));
  const library = visible.filter((d) => d.is_library);
  const mine = visible.filter((d) => !d.is_library && (manage || d.created_by === access.user_id));
  const editable = (d: DrillRow) => manage || d.created_by === access.user_id;
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { category: cat, retired: showRetired ? "1" : undefined, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const list = (title: string, items: DrillRow[], empty: string) => (
    <Card>
      <CardHeader title={title} description={`${items.length} drill${items.length === 1 ? "" : "s"}`} />
      {items.length === 0 ? (
        <CardBody>
          <p className="text-sm text-slate">{empty}</p>
        </CardBody>
      ) : (
        <ul className="divide-y divide-mist">
          {items.map((d) => (
            <li key={d.id}>
              <Link href={editable(d) ? `${base}/${d.id}` : `${base}/${d.id}`} className="flex items-center gap-3 px-5 py-3.5 hover:bg-paper">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{d.title}</p>
                  <p className="mt-0.5 truncate text-xs text-slate">
                    {categoryLabel(d.category)} · {DIFFICULTY.find((x) => x.key === d.difficulty)?.label} · {stageName(d.nusa_stage)}
                    {d.repetitions ? ` · ${d.repetitions} reps` : ""}
                    {d.duration_minutes ? ` · ${d.duration_minutes} min` : ""}
                  </p>
                </div>
                {!d.is_active && <Badge>Retired</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
  return (
    <>
      <PageHeader
        eyebrow="Coaching"
        title="Drill library"
        description={manage ? "Drills every coach can assign. Coaches can also keep their own drills." : "Academy drills, plus your own. Assign them from a student's Drills tab."}
        actions={
          <ButtonLink href={`${base}/new`}>
            <Plus className="h-4 w-4" /> Add drill
          </ButtonLink>
        }
      />
      {one(sp, "created") && <Alert tone="success" className="mb-6">Drill added.</Alert>}
      {error && <Alert tone="danger" className="mb-6">Could not load: {error}</Alert>}
      <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <Link href={qs({ category: undefined })} className={cn("rounded-full border px-3 py-1 text-sm whitespace-nowrap", !cat ? "border-ink bg-ink text-white" : "border-mist bg-white")}>
          All
        </Link>
        {DRILL_CATEGORIES.map((c) => (
          <Link
            key={c.key}
            href={qs({ category: c.key })}
            className={cn("rounded-full border px-3 py-1 text-sm whitespace-nowrap", cat === c.key ? "border-ink bg-ink text-white" : "border-mist bg-white")}
          >
            {c.label}
          </Link>
        ))}
        <Link href={qs({ retired: showRetired ? undefined : "1" })} className="rounded-full border border-dashed border-silver px-3 py-1 text-sm whitespace-nowrap text-slate">
          {showRetired ? "Hide retired" : "Show retired"}
        </Link>
      </div>
      <div className="space-y-6">
        {list("Academy library", library, manage ? "No drills in the library yet." : "The academy has not added library drills yet.")}
        {list(manage ? "Coaches' own drills" : "My drills", mine, "None yet — add your own drills to assign to your students.")}
      </div>
    </>
  );
}

export async function DrillEditPage({ access, base, id }: { access: Access; base: string; id?: string }) {
  const manage = can(access, "drills.manage");
  const drill = id ? await getDrill(id) : null;
  if (id && !drill) notFound();
  const editable = !drill || manage || drill.created_by === access.user_id;
  return (
    <>
      <BackLink href={base} label="Drill library" />
      <PageHeader eyebrow="Drill library" title={drill ? drill.title : "Add a drill"} description={drill ? `${categoryLabel(drill.category)} · ${stageName(drill.nusa_stage)}` : undefined} />
      <Card className="max-w-3xl">
        <CardBody>
          {editable ? (
            <DrillForm drill={drill ?? undefined} back={base} canLibrary={manage} />
          ) : (
            <div className="space-y-4">
              <TextBlock label="How to do it" text={drill!.description} />
              <TextBlock label="What it trains" text={drill!.objectives} />
              <p className="text-sm text-slate">
                {drill!.repetitions ? `${drill!.repetitions} reps · ` : ""}
                {drill!.duration_minutes ? `${drill!.duration_minutes} min · ` : ""}
                {DIFFICULTY.find((x) => x.key === drill!.difficulty)?.label}
              </p>
              {drill!.video_url && (
                <a href={drill!.video_url} target="_blank" rel="noopener noreferrer" className="text-sm underline">
                  Watch the demo
                </a>
              )}
              <p className="text-xs text-slate">Only the academy can change library drills.</p>
            </div>
          )}
        </CardBody>
      </Card>
    </>
  );
}

// =============================================================================
// Student / parent: progress and practice
// =============================================================================
type Portal = "student" | "parent";

export function KidPicker({ kids, current, path }: { kids: Kid[]; current: string; path: string }) {
  if (kids.length < 2) return null;
  return (
    <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      {kids.map((k) => (
        <Link
          key={k.id}
          href={`${path}?student=${k.id}`}
          aria-current={k.id === current ? "page" : undefined}
          className={cn("rounded-full border px-3 py-1.5 text-sm whitespace-nowrap", k.id === current ? "border-ink bg-ink text-white" : "border-mist bg-white")}
        >
          {k.first_name}
        </Link>
      ))}
    </div>
  );
}

export async function pickKid(access: Access, portal: Portal, sp: SP) {
  const kids = await familyKids(portal, access);
  const wanted = one(sp, "student");
  const kid = kids.find((k) => k.id === wanted) ?? kids[0] ?? null;
  return { kids, kid };
}

export function NoKid({ portal }: { portal: Portal }) {
  return (
    <Alert tone="info">
      {portal === "parent" ? "No junior is linked to your account yet." : "Your student profile is not set up yet. Please contact the academy."}
    </Alert>
  );
}

const FAMILY_TABS = [
  { key: "journey", label: "Journey" },
  { key: "notes", label: "Lesson notes" },
  { key: "assessments", label: "Assessments" },
  { key: "videos", label: "Videos" },
] as const;

export async function FamilyProgressPage({ access, portal, sp }: { access: Access; portal: Portal; sp: SP }) {
  const { kids, kid } = await pickKid(access, portal, sp);
  const multi = portal === "parent";
  const header = (
    <PageHeader
      eyebrow={multi ? "Family" : `Your ${BRAND.journey}`}
      title={multi && kid ? `${kid.first_name}'s progress` : "My progress"}
      description="Lesson notes, assessments, milestones and swing videos from the academy."
    />
  );
  if (!kid) return (<>{header}<NoKid portal={portal} /></>);

  const path = `/${portal}/progress`;
  const self = multi ? `${path}?student=${kid.id}` : path;
  const tab = (FAMILY_TABS.some((t) => t.key === one(sp, "tab")) ? one(sp, "tab") : "journey") as (typeof FAMILY_TABS)[number]["key"];
  const today = academyDayRange().ymd;
  const [notes, assessments, milestones, videos, consent] = await Promise.all([
    notesFor(kid.id),
    assessmentsFor(kid.id),
    milestonesFor(kid.id),
    videosFor(kid.id),
    consentFor([kid.id]),
  ]);
  const shared = notes.rows.filter((n) => n.published_at);
  const sharedA = assessments.rows.filter((a) => a.shared_at);
  const ready = videos.rows.filter((v) => v.status === "ready" || v.uploaded_by === access.user_id);
  const reached = milestones.rows.filter((m) => m.achieved_at).length;
  const tabs = FAMILY_TABS.map((t) => ({
    ...t,
    count: t.key === "notes" ? shared.length : t.key === "assessments" ? sharedA.length : t.key === "videos" ? ready.length : 0,
  }));

  return (
    <>
      {header}
      <KidPicker kids={kids} current={kid.id} path={path} />
      <TabNav href={self} tabs={tabs} current={tab} />

      {tab === "journey" && (
        <div className="space-y-6">
          <Card>
            <CardBody>
              <JourneyRail current={kid.nusa_stage} />
              <p className="mt-4 text-sm">
                Now in <span className="font-semibold">{stageName(kid.nusa_stage)}</span>
                <span className="text-slate"> — {STAGES.find((s) => s.key === kid.nusa_stage)?.line}</span>
              </p>
            </CardBody>
          </Card>
          <div>
            <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate uppercase">
              Milestones {milestones.rows.length ? `· ${reached} of ${milestones.rows.length} reached` : ""}
            </h2>
            <MilestoneList rows={milestones.rows} />
          </div>
          {shared[0] && (
            <Card>
              <CardHeader title="Latest lesson notes" action={<Link className="text-sm underline" href={`${self}${multi ? "&" : "?"}tab=notes`}>All notes</Link>} />
              <CardBody>
                <NoteView n={shared[0]} />
              </CardBody>
            </Card>
          )}
        </div>
      )}

      {tab === "notes" && (
        <section className="space-y-4">
          {shared.length === 0 ? (
            <Card>
              <EmptyState icon={MessageSquareText} title="No lesson notes yet" description="Your coach shares notes here after lessons." />
            </Card>
          ) : (
            shared.map((n) => (
              <Card key={n.id}>
                <CardHeader title={`Lesson ${formatDate(n.lesson_date)}`} />
                <CardBody>
                  <NoteView n={n} />
                </CardBody>
              </Card>
            ))
          )}
        </section>
      )}

      {tab === "assessments" && (
        <section className="space-y-4">
          {sharedA.length === 0 ? (
            <Card>
              <EmptyState icon={ClipboardList} title="No assessments yet" description="Assessments appear here when your coach shares them." />
            </Card>
          ) : (
            sharedA.map((a) => (
              <Card key={a.id}>
                <CardHeader title={assessmentTitle(a)} />
                <CardBody>
                  <AssessmentView a={a} />
                </CardBody>
              </Card>
            ))
          )}
        </section>
      )}

      {tab === "videos" && (
        <section className="space-y-4">
          {!consent.has(kid.id) ? (
            <Card>
              <CardHeader
                title="Swing videos"
                description="Before the academy records or stores swing videos, we need your agreement. Videos stay private and are only played through short-lived secure links."
              />
              <CardBody>
                {kid.is_junior && portal === "student" ? (
                  <p className="text-sm text-slate">A parent or guardian needs to agree in their app first.</p>
                ) : (
                  <ConsentForm studentId={kid.id} name={kid.first_name} junior={kid.is_junior} />
                )}
              </CardBody>
            </Card>
          ) : (
            <Disclosure summary={<span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> Upload a swing video for your coach</span>} open={ready.length === 0}>
              <VideoUploader studentId={kid.id} maxMb={await maxUploadMb()} today={today} />
            </Disclosure>
          )}
          {ready.length === 0 ? (
            <Card>
              <EmptyState icon={Video} title="No swing videos yet" />
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {ready.map((v) => (
                <Card key={v.id}>
                  <CardBody className="space-y-3">
                    {v.status === "ready" ? <VideoPlayer path={v.storage_path} mime={v.mime_type} /> : <Alert tone="warning">Upload not finished — try again.</Alert>}
                    <p className="text-sm font-medium">{v.title ?? "Swing video"}</p>
                    <p className="text-xs text-slate">
                      {v.captured_on ? formatDate(v.captured_on) : formatDate(v.created_at)}
                      {v.camera_angle ? ` · ${cameraLabel(v.camera_angle)}` : ""}
                      {v.club ? ` · ${v.club}` : ""}
                    </p>
                    {v.coach_feedback ? <TextBlock label="Coach feedback" text={v.coach_feedback} muted /> : <p className="text-xs text-slate">No coach feedback yet.</p>}
                    <TextBlock label="Technical observations" text={v.technical_observations} />
                    <DeleteVideoButton id={v.id} path={v.storage_path} />
                  </CardBody>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

export async function FamilyPracticePage({ access, portal, sp }: { access: Access; portal: Portal; sp: SP }) {
  const { kids, kid } = await pickKid(access, portal, sp);
  const multi = portal === "parent";
  const header = (
    <PageHeader
      eyebrow={multi ? "Family" : "Strengthen"}
      title={multi && kid ? `${kid.first_name}'s practice` : "My practice"}
      description="Drills from your coach. Log each practice — your coach sees it."
    />
  );
  if (!kid) return (<>{header}<NoKid portal={portal} /></>);
  const today = academyDayRange().ymd;
  const { rows, error } = await assignmentsFor(kid.id);
  const open = rows.filter((a) => ["assigned", "in_progress"].includes(a.status));
  const waiting = rows.filter((a) => a.status === "completed");
  const closed = rows.filter((a) => ["reviewed", "cancelled"].includes(a.status));

  const card = (a: AssignmentRow, canLog: boolean) => (
    <Card key={a.id}>
      <CardHeader title={a.drills?.title ?? "Drill"} description={<DrillFacts a={a} />} action={<DrillStatus status={a.status} />} />
      <CardBody className="space-y-4">
        <TextBlock label={`From ${a.coaches?.display_name ?? "your coach"}`} text={a.instructions} muted />
        {a.drills && (
          <Disclosure summary="How to do the drill">
            <div className="space-y-3">
              <TextBlock label="Steps" text={a.drills.description} />
              <TextBlock label="What it trains" text={a.drills.objectives} />
              {a.drills.video_url && (
                <a href={a.drills.video_url} target="_blank" rel="noopener noreferrer" className="text-sm underline">
                  Watch the demo
                </a>
              )}
            </div>
          </Disclosure>
        )}
        <TextBlock label="Coach review" text={a.coach_review} />
        {canLog && (
          <Disclosure summary="Log practice" open={a.practice_logs.length === 0}>
            <PracticeForm studentDrillId={a.id} today={today} done={a.status === "completed"} />
          </Disclosure>
        )}
        {a.practice_logs.length > 0 && (
          <Disclosure summary={`My practice (${a.practice_logs.length})`}>
            <ul className="divide-y divide-mist">
              {a.practice_logs.map((l) => (
                <li key={l.id} className="flex items-start gap-3 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <span className="font-medium">{formatDate(l.practised_on)}</span>
                    <span className="text-slate">
                      {l.repetitions !== null ? ` · ${l.repetitions} reps` : ""}
                      {l.duration_minutes !== null ? ` · ${l.duration_minutes} min` : ""}
                      {l.success_rate !== null ? ` · ${l.success_rate}%` : ""}
                    </span>
                    {l.feedback && <p className="text-slate">{l.feedback}</p>}
                  </div>
                  {l.logged_by === access.user_id && (
                    <ConfirmAction
                      trigger="Delete"
                      triggerVariant="ghost"
                      title="Delete this practice entry?"
                      confirmLabel="Delete"
                      confirmVariant="danger"
                      action={deletePracticeLogAction}
                      hidden={{ id: l.id }}
                    />
                  )}
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
      </CardBody>
    </Card>
  );

  return (
    <>
      {header}
      <KidPicker kids={kids} current={kid.id} path={`/${portal}/practice`} />
      {error && <Alert tone="danger" className="mb-6">Could not load: {error}</Alert>}
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={Dumbbell} title="No drills yet" description="Your coach assigns drills after your lessons." />
        </Card>
      ) : (
        <div className="space-y-8">
          {open.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate uppercase">To practise</h2>
              <div className="grid gap-4 lg:grid-cols-2">{open.map((a) => card(a, true))}</div>
            </section>
          )}
          {waiting.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate uppercase">Waiting for coach review</h2>
              <div className="grid gap-4 lg:grid-cols-2">{waiting.map((a) => card(a, true))}</div>
            </section>
          )}
          {closed.length > 0 && (
            <Disclosure summary={`Finished (${closed.length})`}>
              <div className="grid gap-4 lg:grid-cols-2">{closed.map((a) => card(a, false))}</div>
            </Disclosure>
          )}
        </div>
      )}
    </>
  );
}
