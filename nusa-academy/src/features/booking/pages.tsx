import Link from "next/link";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock, Inbox, MapPin, Plane, UserRound, UsersRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { can } from "@/lib/auth/access";
import { refreshBusyTimes } from "@/lib/calendar/busy-sync";
import type { Access } from "@/lib/auth/types";
import type { StaffBase } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { cn, formatDateTime, formatMYR } from "@/lib/utils";
import { cancelBookingAction, removeTimeOffAction } from "./actions";
import { BookingSummary, DayHeading, RequestList, StaffCancel, StatusBadge, TextLink, when } from "./components";
import { AUDIENCE_LABEL } from "./constants";
import { AvailabilityForm, ConfirmSlotForm, ReasonAction, StaffBookingForm, StaffMoveForm, type AvailabilityRow } from "./forms";
import { bookableStudents, bookingCatalogue, bookingSettings, firstFreeSlot, listBookings, listSessions, studentName, type BookingRow } from "./queries";
import { addDays, dayLabel, isYmd, timeOf, timeRange, todayYmd, weekStart, ymdOf, zonedIso } from "./time";
import { TimeOffForm } from "./forms";
import { currentTermsRef } from "@/features/terms/queries";
import { BRAND } from "@/lib/brand";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const guid = (v: string | undefined) => (v && GUID.test(v) ? v : undefined);

function qs(base: string, params: Record<string, string | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

function BookedBanner({ booked }: { booked?: string }) {
  if (booked === "confirmed") return <Alert tone="success" title="Lesson booked" className="mb-6">It is confirmed and in the calendar.</Alert>;
  if (booked === "requested")
    return (
      <Alert tone="info" title="Request sent" className="mb-6">
        The coach will confirm or suggest another time. You will see the answer here.
      </Alert>
    );
  return null;
}

// =============================================================================
// Availability and time off (coach portal, and staff on a coach's profile)
// =============================================================================
export async function AvailabilityPage({ access, coachId, back }: { access: Access; coachId: string; back?: { href: string; label: string } }) {
  const supabase = await createClient();
  const [coach, avail, timeOff] = await Promise.all([
    supabase
      .from("coaches")
      .select("id, display_name, auto_booking_enabled, coach_locations(location_id, is_primary, locations(id, name, is_active))")
      .eq("id", coachId)
      .maybeSingle(),
    supabase.from("coach_availability").select("location_id, weekday, start_time, end_time").eq("coach_id", coachId).eq("is_active", true),
    supabase.from("coach_time_off").select("id, starts_at, ends_at, reason").eq("coach_id", coachId).gte("ends_at", new Date().toISOString()).order("starts_at"),
  ]);
  if (!coach.data) {
    return (
      <>
        {back && <BackLink {...back} />}
        <Card>
          <EmptyState icon={UserRound} title="Coach not found" />
        </Card>
      </>
    );
  }
  type Link = { location_id: string; is_primary: boolean; locations: { id: string; name: string; is_active: boolean } | null };
  const links = ((coach.data.coach_locations ?? []) as unknown as Link[]).sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  const rows = (avail.data ?? []) as (AvailabilityRow & { location_id: string })[];
  const own = coachId === access.coach_id;
  const canEdit = can(access, "schedules.manage") || (own && can(access, "availability.manage_own"));

  // Can anyone actually book these hours? Hours, closures, time off and lesson
  // length all have to line up, so ask the same database rules students use.
  const today = todayYmd();
  const { data: offered } = await supabase
    .from("programme_locations")
    .select("location_id, programme_id, programmes!inner(is_active)")
    .eq("is_active", true)
    .eq("programmes.is_active", true)
    .in("location_id", links.length ? links.map((l) => l.location_id) : ["00000000-0000-0000-0000-000000000000"]);
  const bookable = new Map<string, { next: string | null; lessons: number }>();
  await refreshBusyTimes([coachId], { maxAgeMinutes: 5, timeoutMs: 4000 });
  await Promise.all(
    links
      .filter((l) => l.locations?.is_active && rows.some((r) => r.location_id === l.location_id))
      .map(async (l) => {
        const lessons = (offered ?? []).filter((o) => o.location_id === l.location_id).map((o) => o.programme_id as string);
        const firsts = await Promise.all(lessons.map((pid) => firstFreeSlot(coachId, l.location_id, pid, today, addDays(today, 60))));
        const next = firsts.filter((x): x is string => Boolean(x)).sort()[0] ?? null;
        bookable.set(l.location_id, { next, lessons: lessons.length });
      }),
  );

  return (
    <>
      {back && <BackLink {...back} />}
      <PageHeader
        eyebrow={own ? "My schedule" : coach.data.display_name}
        title="Availability"
        description={
          coach.data.auto_booking_enabled
            ? "Students book these times instantly (where the location and programme also allow it)."
            : "Students send requests for these times; each one waits for approval."
        }
      />
      {!canEdit && (
        <Alert tone="info" className="mb-6">
          View only. Changing availability needs the “Manage schedules” permission{own ? " or “Manage own availability”" : ""}.
        </Alert>
      )}
      {links.length === 0 && (
        <Alert tone="warning" className="mb-6">
          No location yet. The academy adds coaches to locations on the Coaches page; availability is set per location.
        </Alert>
      )}
      <div className="grid gap-6 2xl:grid-cols-2 [&>*]:min-w-0">
        <div className="space-y-6">
          {links.map((l) => {
            const mine = rows.filter((r) => r.location_id === l.location_id);
            return (
              <Card key={l.location_id}>
                <CardHeader
                  title={
                    <span className="inline-flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-silver" aria-hidden="true" /> {l.locations?.name}
                    </span>
                  }
                  description={mine.length ? `${mine.length} weekly block${mine.length === 1 ? "" : "s"}` : "Not available here yet"}
                  action={l.is_primary ? <Badge tone="silver">Home base</Badge> : !l.locations?.is_active ? <Badge>Closed</Badge> : undefined}
                />
                <CardBody>
                  {(() => {
                    const b = bookable.get(l.location_id);
                    if (!b) return null;
                    if (b.next)
                      return (
                        <p className="mb-4 text-sm text-success" data-testid="next-bookable">
                          Next free time: {formatDateTime(b.next, { weekday: "short" })}
                        </p>
                      );
                    return (
                      <div className="mb-4" data-testid="not-bookable">
                      <Alert tone="warning" title="Students can’t book these hours yet">
                        {b.lessons === 0
                          ? "No lesson is offered at this location yet. Add one under Programmes → Locations & prices."
                          : "Nothing is free in the next 60 days. Check that the location’s opening hours cover these times, that each block is at least as long as the lesson, and that there is no closure or time off."}
                      </Alert>
                      </div>
                    );
                  })()}
                  {canEdit ? (
                    <AvailabilityForm coachId={coachId} locationId={l.location_id} rows={mine} />
                  ) : mine.length === 0 ? (
                    <p className="text-sm text-slate">No hours set.</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {[1, 2, 3, 4, 5, 6, 0].flatMap((d) =>
                        mine
                          .filter((r) => r.weekday === d)
                          .map((r) => (
                            <li key={`${d}-${r.start_time}`} className="flex gap-3">
                              <span className="w-12 text-slate">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]}</span>
                              {r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)}
                            </li>
                          )),
                      )}
                    </ul>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
        <Card className="self-start">
          <CardHeader title="Time off" description="Leave, tournaments, appointments. No one can book you during time off." />
          <CardBody className="space-y-5">
            {(timeOff.data ?? []).length === 0 ? (
              <p className="text-sm text-slate">No upcoming time off.</p>
            ) : (
              <ul className="divide-y divide-mist rounded-xl border border-mist">
                {(timeOff.data ?? []).map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <Plane className="h-4 w-4 text-silver" aria-hidden="true" />
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">
                        {formatDateTime(t.starts_at, { weekday: "short" })} → {formatDateTime(t.ends_at, { weekday: "short" })}
                      </p>
                      {t.reason && <p className="text-xs text-slate">{t.reason}</p>}
                    </div>
                    {canEdit && (
                      <ConfirmAction
                        trigger="Remove"
                        triggerVariant="ghost"
                        title="Remove this time off?"
                        description="Students will be able to book these times again."
                        confirmLabel="Remove"
                        action={removeTimeOffAction}
                        hidden={{ id: t.id }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canEdit && <TimeOffForm coachId={coachId} today={todayYmd()} />}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

// =============================================================================
// Staff calendar (day / week), by location and coach
// =============================================================================
export async function SchedulePage({ access, base, sp }: { access: Access; base: StaffBase; sp: SP }) {
  const today = todayYmd();
  const date = isYmd(one(sp, "date")) ? one(sp, "date")! : today;
  const view = one(sp, "view") === "week" ? "week" : "day";
  const locationId = guid(one(sp, "location"));
  const coachId = guid(one(sp, "coach"));
  const from = view === "week" ? weekStart(date) : date;
  const days = view === "week" ? 7 : 1;
  const range = { from: zonedIso(from, "00:00"), to: zonedIso(addDays(from, days), "00:00") };

  const canManage = can(access, "bookings.manage");
  const canApprove = canManage || can(access, "bookings.approve");
  const [catalogue, sessions, requests, pending] = await Promise.all([
    bookingCatalogue(),
    listSessions({ ...range, coachId, locationId }),
    listBookings({ ...range, statuses: ["requested"], coachId, locationId }),
    listBookings({ from: new Date().toISOString(), statuses: ["requested"], limit: 200 }),
  ]);
  const link = (p: Record<string, string | undefined>) =>
    qs(`${base}/schedule`, { view, date, location: locationId, coach: coachId, ...p });
  const step = view === "week" ? 7 : 1;
  const dayList = Array.from({ length: days }, (_, i) => addDays(from, i));
  const byDay = (ymd: string) => ({
    sessions: sessions.rows.filter((s) => ymdOf(s.starts_at, s.locations?.timezone) === ymd),
    requests: requests.rows.filter((b) => ymdOf(b.starts_at, b.locations?.timezone) === ymd),
  });
  const total = sessions.rows.length;

  return (
    <>
      <PageHeader
        eyebrow="Bookings"
        title="Schedule"
        description="Every lesson by day or week. Filter by location and coach."
        actions={
          <div className="flex flex-wrap gap-2">
            {canApprove && (
              <ButtonLink href={`${base}/schedule/requests`} variant="secondary">
                <Inbox className="h-4 w-4" /> Requests{pending.rows.length ? ` (${pending.rows.length})` : ""}
              </ButtonLink>
            )}
            {canManage && (
              <ButtonLink href={qs(`${base}/schedule/new`, { date, location: locationId, coach: coachId })}>
                <CalendarPlus className="h-4 w-4" /> New booking
              </ButtonLink>
            )}
          </div>
        }
      />
      <BookedBanner booked={one(sp, "booked")} />
      {(sessions.error || requests.error) && <Alert tone="danger" className="mb-6">Could not load the schedule: {sessions.error ?? requests.error}</Alert>}

      <Card className="mb-6">
        <CardBody className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <form method="get" className="grid flex-1 gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="date" value={date} />
            <label className="text-sm">
              <span className="mb-1.5 block font-medium">Location</span>
              <Select name="location" defaultValue={locationId ?? ""}>
                <option value="">All locations</option>
                {catalogue.locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </Select>
            </label>
            <label className="text-sm">
              <span className="mb-1.5 block font-medium">Coach</span>
              <Select name="coach" defaultValue={coachId ?? ""}>
                <option value="">All coaches</option>
                {catalogue.coaches.map((c) => (
                  <option key={c.id} value={c.id}>{c.display_name}</option>
                ))}
              </Select>
            </label>
            <button type="submit" className={buttonClass("secondary", "md", "self-end")}>Show</button>
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-mist p-0.5" role="group" aria-label="View">
              {(["day", "week"] as const).map((v) => (
                <Link
                  key={v}
                  href={link({ view: v })}
                  aria-current={view === v ? "page" : undefined}
                  className={cn("rounded-[0.6rem] px-3 py-1.5 text-sm font-medium capitalize", view === v ? "bg-ink text-white" : "text-slate hover:text-ink")}
                >
                  {v}
                </Link>
              ))}
            </div>
            <Link href={link({ date: addDays(date, -step) })} className={buttonClass("ghost", "sm")} aria-label={`Previous ${view}`}>
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <Link href={link({ date: today })} className={buttonClass("ghost", "sm")}>Today</Link>
            <Link href={link({ date: addDays(date, step) })} className={buttonClass("ghost", "sm")} aria-label={`Next ${view}`}>
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
        </CardBody>
      </Card>

      <p className="mb-3 text-sm text-slate">
        {view === "week" ? `${dayLabel(from)} – ${dayLabel(addDays(from, 6))}` : dayLabel(from, { weekday: "long", year: "numeric" })} ·{" "}
        <span className="font-semibold text-ink">{total}</span> lesson{total === 1 ? "" : "s"}
        {requests.rows.length > 0 && ` · ${requests.rows.length} waiting for approval`}
      </p>

      <Card>
        {total === 0 && requests.rows.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title={view === "week" ? "No lessons this week" : "No lessons on this day"}
            description="Bookings appear here as soon as they are made or approved."
            action={canManage ? <ButtonLink href={qs(`${base}/schedule/new`, { date, location: locationId, coach: coachId })}>New booking</ButtonLink> : undefined}
          />
        ) : (
          <div className="divide-y divide-mist">
            {dayList.map((ymd) => {
              const d = byDay(ymd);
              if (view === "week" && d.sessions.length === 0 && d.requests.length === 0) return null;
              return (
                <section key={ymd} aria-label={dayLabel(ymd, { weekday: "long" })} className="pb-2">
                  <DayHeading ymd={ymd} today={today} count={d.sessions.length} />
                  <ul className="divide-y divide-mist/70">
                    {d.sessions.map((s) => {
                      const live = s.bookings.filter((b) => b.status === "confirmed" || b.status === "completed" || b.status === "no_show");
                      const tz = s.locations?.timezone;
                      return (
                        <li key={s.id} className="grid gap-3 px-5 py-3.5 sm:grid-cols-[7.5rem_1fr]">
                          <div className="text-sm font-semibold tabular-nums">{timeRange(s.starts_at, s.ends_at, tz)}</div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <p className="text-sm font-medium">{s.programmes?.name}</p>
                              <span className="inline-flex items-center gap-1 text-xs text-slate">
                                <UserRound className="h-3 w-3" aria-hidden="true" /> {s.coaches?.display_name}
                              </span>
                              <span className="inline-flex items-center gap-1 text-xs text-slate">
                                <MapPin className="h-3 w-3" aria-hidden="true" /> {s.locations?.name}
                              </span>
                              {s.capacity > 1 && (
                                <Badge tone={live.length >= s.capacity ? "warning" : "neutral"}>
                                  <UsersRound className="h-3 w-3" aria-hidden="true" /> {live.length}/{s.capacity}
                                </Badge>
                              )}
                            </div>
                            <ul className="mt-2 space-y-2">
                              {s.bookings
                                .filter((b) => b.status !== "rejected")
                                .map((b) => (
                                  <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-paper px-3 py-2">
                                    <span className="min-w-0 flex-1 text-sm">
                                      {studentName(b)}
                                      {b.students?.is_junior && <span className="text-slate"> (junior)</span>}
                                      {b.student_note && <span className="block truncate text-xs text-slate">“{b.student_note}”</span>}
                                    </span>
                                    <StatusBadge status={b.status} late={b.is_late_cancellation} />
                                    {canManage && b.status === "confirmed" && Date.parse(s.starts_at) > Date.now() && (
                                      <>
                                        <StaffMoveForm bookingId={b.id} date={ymdOf(s.starts_at, tz)} time={timeOf(s.starts_at, tz)} />
                                        <StaffCancel b={{ ...b, starts_at: s.starts_at, ends_at: s.ends_at, locations: s.locations }} />
                                      </>
                                    )}
                                  </li>
                                ))}
                            </ul>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {d.requests.length > 0 && (
                    <div className="mx-5 mt-2 rounded-xl border border-warning/20 bg-warning-soft/40">
                      <p className="px-5 pt-3 text-xs font-semibold text-warning">Waiting for approval</p>
                      <RequestList rows={d.requests} canDecide={canApprove} />
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </Card>
    </>
  );
}

export async function StaffRequestsPage({ access, base }: { access: Access; base: StaffBase }) {
  const { rows, error } = await listBookings({ from: new Date().toISOString(), statuses: ["requested"], limit: 300 });
  const canDecide = can(access, "bookings.approve") || can(access, "bookings.manage");
  return (
    <>
      <BackLink href={`${base}/schedule`} label="Schedule" />
      <PageHeader
        eyebrow="Bookings"
        title="Booking requests"
        description="Requests for coaches and programmes that need approval. Approving creates the lesson; declining tells the student why."
      />
      {error && <Alert tone="danger" className="mb-6">Could not load requests: {error}</Alert>}
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={Inbox} title="No requests waiting" description="New requests from students and parents appear here." />
        ) : (
          <RequestList rows={rows} canDecide={canDecide} />
        )}
      </Card>
    </>
  );
}

export async function StaffNewBookingPage({ base, sp }: { base: StaffBase; sp: SP }) {
  const supabase = await createClient();
  const [catalogue, students] = await Promise.all([
    bookingCatalogue(),
    supabase.from("students").select("id, first_name, last_name, is_junior").eq("status", "active").order("first_name").order("last_name").limit(2000),
  ]);
  const options = {
    students: (students.data ?? []).map((s) => ({ id: s.id, name: `${s.first_name} ${s.last_name}`.trim(), is_junior: s.is_junior })),
    locations: catalogue.locations.map((l) => ({ id: l.id, name: l.name })),
    programmes: catalogue.programmes.map((p) => ({
      id: p.id, name: p.name, audience: p.audience, minutes: p.default_duration_minutes, locationIds: p.programme_locations.map((x) => x.location_id),
    })),
    coaches: catalogue.coaches.map((c) => ({ id: c.id, name: c.display_name, locationIds: c.coach_locations.map((x) => x.location_id) })),
  };
  const date = one(sp, "date");
  return (
    <>
      <BackLink href={`${base}/schedule`} label="Schedule" />
      <PageHeader eyebrow="Bookings" title="New booking" description="Book a lesson for a student, e.g. after a phone call or at the counter." />
      {students.error && <Alert tone="warning" className="mb-6">You cannot see the student list. Ask for the “View students” permission.</Alert>}
      <Card className="max-w-2xl">
        <CardBody>
          <StaffBookingForm
            options={options}
            done={`${base}/schedule`}
            initial={{
              date: isYmd(date) && date >= todayYmd() ? date : todayYmd(),
              location_id: guid(one(sp, "location")) ?? "",
              coach_id: guid(one(sp, "coach")) ?? "",
            }}
          />
        </CardBody>
      </Card>
    </>
  );
}

// =============================================================================
// Coach: requests to decide + upcoming lessons
// =============================================================================
export async function CoachBookingsPage({ access }: { access: Access }) {
  const coachId = access.coach_id!;
  const now = new Date().toISOString();
  const [requests, upcoming] = await Promise.all([
    listBookings({ from: now, statuses: ["requested"], coachId }),
    listBookings({ from: now, to: new Date(Date.now() + 60 * 86400000).toISOString(), statuses: ["confirmed"], coachId }),
  ]);
  const canDecide = can(access, "bookings.approve_own") || can(access, "bookings.approve") || can(access, "bookings.manage");
  const days = [...new Set(upcoming.rows.map((b) => ymdOf(b.starts_at, b.locations?.timezone)))];
  const today = todayYmd();
  return (
    <>
      <PageHeader
        eyebrow="My schedule"
        title="Bookings"
        description="Approve or decline requests, and see who you are teaching in the next 60 days."
        actions={
          <>
            <ButtonLink href="/account#calendar" variant="secondary">
              <CalendarPlus className="h-4 w-4" /> Google Calendar
            </ButtonLink>
            <ButtonLink href="/coach/availability" variant="secondary">
              <Clock className="h-4 w-4" /> My availability
            </ButtonLink>
          </>
        }
      />
      {(requests.error || upcoming.error) && <Alert tone="danger" className="mb-6">Could not load bookings: {requests.error ?? upcoming.error}</Alert>}
      <Card className="mb-6">
        <CardHeader title={`Requests${requests.rows.length ? ` (${requests.rows.length})` : ""}`} description="Students waiting for your answer." />
        {requests.rows.length === 0 ? (
          <EmptyState icon={Inbox} title="No requests waiting" description="When students ask for a lesson with you, it shows up here." />
        ) : (
          <RequestList rows={requests.rows} canDecide={canDecide} showCoach={false} />
        )}
      </Card>
      <Card>
        <CardHeader title="Upcoming lessons" />
        {upcoming.rows.length === 0 ? (
          <EmptyState icon={CalendarDays} title="Nothing booked yet" description="Confirmed lessons appear here." />
        ) : (
          days.map((ymd) => (
            <section key={ymd}>
              <DayHeading ymd={ymd} today={today} />
              <ul className="divide-y divide-mist/70">
                {upcoming.rows
                  .filter((b) => ymdOf(b.starts_at, b.locations?.timezone) === ymd)
                  .map((b) => (
                    <li key={b.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-start">
                      <BookingSummary b={b} showCoach={false} />
                      <StaffCancel b={b} />
                    </li>
                  ))}
              </ul>
            </section>
          ))
        )}
      </Card>
    </>
  );
}

// =============================================================================
// Student / guardian: my bookings
// =============================================================================
export async function MyBookingsPage({ access, portal, sp }: { access: Access; portal: "student" | "parent"; sp: SP }) {
  const students = await bookableStudents(portal, access);
  const ids = portal === "student" ? (access.student_id ? [access.student_id] : []) : undefined;
  const now = new Date().toISOString();
  const [upcoming, past, policy] = await Promise.all([
    listBookings({ from: now, statuses: ["requested", "confirmed"], studentIds: ids }),
    listBookings({ to: now, studentIds: ids, ascending: false, limit: 30 }),
    bookingSettings(),
  ]);
  const recentClosed = (await listBookings({ from: now, statuses: ["rejected", "cancelled"], studentIds: ids, limit: 20 })).rows;
  // The late-cancellation rate each student agreed to when booking (else today's rate).
  const upcomingIds = upcoming.rows.map((b) => b.id);
  const agreed = new Map<string, number>();
  if (upcomingIds.length) {
    const { data } = await (await createClient())
      .from("terms_acceptances")
      .select("booking_id, late_fee_percent")
      .in("booking_id", upcomingIds);
    for (const r of data ?? []) if (r.booking_id) agreed.set(r.booking_id, r.late_fee_percent);
  }
  const lateFee = (b: BookingRow) => {
    if (b.package_purchase_id || b.price_myr === null || Number(b.price_myr) <= 0) return null;
    const pct = agreed.get(b.id) ?? policy.lateFeePercent;
    return pct > 0 ? { pct, amount: Math.round(Number(b.price_myr) * pct) / 100 } : null;
  };
  const bookHref = `/${portal}/book`;
  const canBookFor = new Set(students.map((s) => s.id));
  const multi = portal === "parent";

  const actions = (b: BookingRow) => {
    if (!canBookFor.has(b.student_id)) return null;
    const hoursLeft = (Date.parse(b.starts_at) - Date.now()) / 3600000;
    const late = b.status === "confirmed" && hoursLeft < policy.cancelHours;
    const fee = late ? lateFee(b) : null;
    return (
      <div className="flex shrink-0 flex-wrap items-start gap-2">
        {hoursLeft >= policy.rescheduleHours ? (
          <ButtonLink href={qs(bookHref, { reschedule: b.id })} size="sm" variant="secondary">
            Change time
          </ButtonLink>
        ) : null}
        <ReasonAction
          trigger={b.status === "requested" ? "Withdraw" : "Cancel"}
          triggerVariant="ghost"
          title={b.status === "requested" ? "Withdraw this request?" : "Cancel this lesson?"}
          description={
            late ? (
              <span className="text-warning">
                This lesson starts in less than {policy.cancelHours} hours, so it counts as a <strong>late cancellation</strong>
                {fee
                  ? <>: a fee of <strong>{formatMYR(fee.amount)}</strong> ({fee.pct}% of the lesson price) is charged, unless a package you hold covers the lesson (then one credit is used).</>
                  : " and may still use a credit."}
              </span>
            ) : (
              `${when(b)} · ${b.programmes?.name}`
            )
          }
          placeholder="Let your coach know why (optional)"
          confirmLabel={b.status === "requested" ? "Withdraw" : "Cancel lesson"}
          confirmVariant="danger"
          action={cancelBookingAction}
          hidden={{ booking_id: b.id }}
        />
      </div>
    );
  };

  return (
    <>
      <PageHeader
        eyebrow={portal === "student" ? `Your ${BRAND.journey}` : "Parent / Guardian"}
        title={portal === "student" ? "My bookings" : "Bookings"}
        description={`Change a lesson up to ${policy.rescheduleHours} hours before it starts. Cancelling less than ${policy.cancelHours} hours before counts as a late cancellation.`}
        actions={
          students.length > 0 ? (
            <ButtonLink href={bookHref}>
              <CalendarPlus className="h-4 w-4" /> Book a lesson
            </ButtonLink>
          ) : undefined
        }
      />
      <BookedBanner booked={one(sp, "booked")} />
      {upcoming.error && <Alert tone="danger" className="mb-6">Could not load bookings: {upcoming.error}</Alert>}
      <Card className="mb-6">
        <CardHeader title="Upcoming" />
        {upcoming.rows.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No lessons booked"
            description={students.length ? "Pick a coach and a time that suits you." : portal === "parent" ? "Add a junior first, then book their lessons here." : "Your student profile is not active."}
            action={students.length ? <ButtonLink href={bookHref}>Book a lesson</ButtonLink> : portal === "parent" ? <ButtonLink href="/parent/register-junior">Add your child</ButtonLink> : undefined}
          />
        ) : (
          <ul className="divide-y divide-mist">
            {upcoming.rows.map((b) => (
              <li key={b.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <StatusBadge status={b.status} />
                  <BookingSummary b={b} showStudent={multi} />
                  {b.status === "confirmed" && (
                    <a href={`/api/calendar/${b.id}`} download className="inline-flex w-fit items-center gap-1.5 text-xs text-slate underline-offset-2 hover:text-ink hover:underline">
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" /> Add to my calendar
                    </a>
                  )}
                </div>
                {actions(b)}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {(recentClosed.length > 0 || past.rows.length > 0) && (
        <Card>
          <CardHeader title="History" description="Declined, cancelled and past lessons." />
          <ul className="divide-y divide-mist">
            {[...recentClosed, ...past.rows].map((b) => (
              <li key={b.id} className="flex flex-col gap-1.5 px-5 py-3.5">
                <StatusBadge status={b.status} late={b.is_late_cancellation} />
                <BookingSummary b={b} showStudent={multi} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Choice({ href, title, sub, aside }: { href: string; title: string; sub?: string; aside?: React.ReactNode }) {
  return (
    <Link href={href} className="group">
      <Card className="flex h-full items-center gap-3 p-4 transition group-hover:border-silver group-hover:shadow-[var(--shadow-pop)]">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{title}</p>
          {sub && <p className="mt-0.5 text-sm text-slate">{sub}</p>}
        </div>
        {aside}
        <ChevronRight className="h-4 w-4 text-slate" aria-hidden="true" />
      </Card>
    </Link>
  );
}

// =============================================================================
// Student / guardian: book a lesson (or a new time for an existing one)
// student → location → programme → coach → week → time → confirm
// =============================================================================
export async function BookFlowPage({ access, portal, sp }: { access: Access; portal: "student" | "parent"; sp: SP }) {
  const base = `/${portal}/book`;
  const done = `/${portal}/bookings`;
  const supabase = await createClient();
  await supabase.rpc("release_unpaid_bookings"); // free times held by lessons that were never paid
  const [students, catalogue, policy] = await Promise.all([bookableStudents(portal, access), bookingCatalogue(), bookingSettings()]);

  // Reschedule: everything but the time is fixed by the existing booking.
  const rescheduleId = guid(one(sp, "reschedule"));
  let moving: BookingRow | null = null;
  if (rescheduleId) {
    const { rows } = await listBookings({ id: rescheduleId, statuses: ["requested", "confirmed"], from: new Date().toISOString() });
    const b = rows[0];
    // Changes close a set number of hours before the lesson (the database checks this too).
    if (b && (Date.parse(b.starts_at) - Date.now()) / 3600000 >= policy.rescheduleHours) moving = b;
  }

  const student = moving ? students.find((s) => s.id === moving!.student_id) : students.find((s) => s.id === one(sp, "student")) ?? (students.length === 1 ? students[0] : undefined);
  const location = catalogue.locations.find((l) => l.id === (moving?.location_id ?? one(sp, "location")));
  const programmesHere = catalogue.programmes.filter(
    (p) =>
      location &&
      p.programme_locations.some((pl) => pl.location_id === location.id) &&
      (!student || p.audience === "all" || (p.audience === "junior") === student.is_junior),
  );
  const programme = moving
    ? catalogue.programmes.find((p) => p.id === moving!.programme_id)
    : programmesHere.find((p) => p.id === one(sp, "programme"));
  const coachesHere = catalogue.coaches.filter((c) => location && c.coach_locations.some((cl) => cl.location_id === location.id));
  const coach = catalogue.coaches.find((c) => c.id === (moving?.coach_id ?? one(sp, "coach")));
  const keep = { student: student?.id, location: location?.id, programme: programme?.id, coach: coach?.id, reschedule: moving?.id };
  const step = (p: Record<string, string | undefined>) => qs(base, { ...keep, ...p });

  const header = (
    <PageHeader
      eyebrow={moving ? "Change time" : "Book a lesson"}
      title={moving ? "Choose a new time" : "Book a lesson"}
      description={
        moving
          ? `${when(moving)} · ${moving.programmes?.name} with ${moving.coaches?.display_name}. Your current lesson stays booked until the new time is confirmed.`
          : `Book at least ${policy.leadHours} hours ahead, up to ${policy.advanceDays} days.`
      }
    />
  );

  if (rescheduleId && !moving) {
    return (
      <>
        <BackLink href={done} label="My bookings" />
        {header}
        <Alert tone="warning">This booking cannot be changed any more. It may have started, been cancelled, or be inside the change window.</Alert>
      </>
    );
  }
  if (students.length === 0) {
    // What was already chosen comes back after the child is added.
    const keep = new URLSearchParams();
    for (const k of ["location", "programme", "coach", "at"]) if (one(sp, k)) keep.set(k, one(sp, k)!);
    const chosen = `/book${keep.size ? `?${keep}` : ""}`;
    return (
      <>
        {header}
        <Card>
          <EmptyState
            icon={UserRound}
            title={portal === "parent" ? "One more step: add your child" : "Your student profile is not active"}
            description={portal === "parent" ? "Tell us who the lesson is for. Then you carry on with this booking." : "Please contact the academy."}
            action={portal === "parent" ? <ButtonLink href={`/parent/register-junior?next=${encodeURIComponent(chosen)}`}>Add your child</ButtonLink> : undefined}
          />
        </Card>
      </>
    );
  }
  if (moving && (!student || !location || !programme || !coach)) {
    return (
      <>
        <BackLink href={done} label="Bookings" />
        {header}
        <Alert tone="warning">This lesson cannot be changed online. Please contact the academy.</Alert>
      </>
    );
  }

  const crumbs = (
    <ol className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate" aria-label="Your choices">
      {portal === "parent" && student && <li>For <strong className="text-ink">{student.first_name}</strong> ·</li>}
      {location && <li><Link className="underline-offset-2 hover:underline" href={moving ? "#" : step({ location: undefined, programme: undefined, coach: undefined })}>{location.name}</Link> ·</li>}
      {programme && <li><Link className="underline-offset-2 hover:underline" href={moving ? "#" : step({ programme: undefined, coach: undefined })}>{programme.name}</Link> ·</li>}
      {coach && <li><Link className="underline-offset-2 hover:underline" href={moving ? "#" : step({ coach: undefined })}>{coach.display_name}</Link></li>}
    </ol>
  );

  const grid = "grid gap-3 sm:grid-cols-2 xl:grid-cols-3";

  // 1. Who
  if (!student) {
    return (
      <>
        {header}
        <h2 className="mb-3 font-semibold">Who is the lesson for?</h2>
        <div className={grid}>
          {students.map((s) => (
            <Choice key={s.id} href={step({ student: s.id, at: one(sp, "at") })} title={`${s.first_name} ${s.last_name}`.trim()} sub={s.is_junior ? "Junior" : undefined} />
          ))}
        </div>
      </>
    );
  }
  // 2. Where
  if (!location) {
    return (
      <>
        {header}
        {crumbs}
        <h2 className="mb-3 font-semibold">Where?</h2>
        {catalogue.locations.length === 0 ? (
          <Card><EmptyState icon={MapPin} title="No locations open for booking yet" /></Card>
        ) : (
          <div className={grid}>
            {catalogue.locations.map((l) => (
              <Choice key={l.id} href={step({ location: l.id })} title={l.name} sub={l.city} />
            ))}
          </div>
        )}
      </>
    );
  }
  // 3. What
  if (!programme) {
    return (
      <>
        {header}
        {crumbs}
        <h2 className="mb-3 font-semibold">Which lesson?</h2>
        {programmesHere.length === 0 ? (
          <Card><EmptyState icon={CalendarDays} title="Nothing to book here yet" description="Try another location." /></Card>
        ) : (
          <div className={grid}>
            {programmesHere.map((p) => {
              const price = p.programme_locations.find((pl) => pl.location_id === location.id)?.price_myr ?? p.base_price_myr;
              return (
                <Choice
                  key={p.id}
                  href={step({ programme: p.id })}
                  title={p.name}
                  sub={[`${p.default_duration_minutes} min`, p.max_participants > 1 ? `up to ${p.max_participants} golfers` : "1-to-1", AUDIENCE_LABEL[p.audience]].join(" · ")}
                  aside={price !== null ? <span className="text-sm font-semibold tabular-nums">{formatMYR(price)}</span> : undefined}
                />
              );
            })}
          </div>
        )}
      </>
    );
  }
  // 4. Who teaches
  if (!coach) {
    const today = todayYmd(location.timezone);
    const until = addDays(today, policy.advanceDays);
    // Coaches' own calendars (busy elsewhere): read again if older than a few minutes.
    await refreshBusyTimes(coachesHere.map((c) => c.id), { maxAgeMinutes: 5, timeoutMs: 4000 });
    const { data: cps } = await supabase.from("coach_prices").select("coach_id, price_myr").eq("programme_id", programme.id);
    const coachPriceOf = (id: string) => (programme.max_participants === 1 ? (cps ?? []).find((x) => x.coach_id === id)?.price_myr : undefined);
    const basePrice = programme.programme_locations.find((pl) => pl.location_id === location.id)?.price_myr ?? programme.base_price_myr;
    const info = await Promise.all(
      coachesHere.map(async (c) => {
        const [mode, next] = await Promise.all([
          supabase.rpc("booking_mode", { p_coach_id: c.id, p_location_id: location.id, p_programme_id: programme.id }).then((r) => r.data as string | null),
          firstFreeSlot(c.id, location.id, programme.id, today, until),
        ]);
        return { c, mode, next };
      }),
    );
    const open = info.filter((x) => x.next);
    const closed = info.filter((x) => !x.next);
    return (
      <>
        {header}
        {crumbs}
        <h2 className="mb-3 font-semibold">Choose a coach</h2>
        {coachesHere.length === 0 ? (
          <Card><EmptyState icon={UserRound} title="No coach teaches here yet" /></Card>
        ) : open.length === 0 ? (
          <Card>
            <EmptyState
              icon={CalendarDays}
              title="No open times for this lesson yet"
              description={`No coach has a free time for ${programme.name} at ${location.name} in the next ${policy.advanceDays} days. Try another lesson or location, or ask the academy.`}
              action={<ButtonLink href={step({ programme: undefined, coach: undefined })} variant="secondary">Choose another lesson</ButtonLink>}
            />
          </Card>
        ) : (
          <div className={grid} data-testid="coach-choices">
            {open.map(({ c, mode, next }) => (
              <Link key={c.id} href={step({ coach: c.id, week: weekStart(ymdOf(next!, location.timezone)) })} className="group">
                <Card className="flex h-full items-center gap-3 p-4 transition group-hover:border-silver group-hover:shadow-[var(--shadow-pop)]">
                  <Avatar name={c.display_name} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{c.display_name}</p>
                    <p className="text-sm text-slate">
                      Next free: {dayLabel(ymdOf(next!, location.timezone))}, {timeOf(next!, location.timezone)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {(coachPriceOf(c.id) ?? basePrice) !== null && (
                      <span className="text-sm font-semibold tabular-nums">{formatMYR(coachPriceOf(c.id) ?? basePrice!)}</span>
                    )}
                    <Badge tone={mode === "automatic" ? "success" : "neutral"}>{mode === "automatic" ? "Instant" : "On request"}</Badge>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
        {open.length > 0 && closed.length > 0 && (
          <p className="mt-4 text-sm text-slate" data-testid="coaches-without-times">
            No open times in the next {policy.advanceDays} days: {closed.map((x) => x.c.display_name).join(", ")}.
          </p>
        )}
      </>
    );
  }

  const tz = location.timezone;
  const today = todayYmd(tz);
  await refreshBusyTimes([coach.id], { maxAgeMinutes: 3, timeoutMs: 4000 });
  const { data: modeData } = await supabase.rpc("booking_mode", { p_coach_id: coach.id, p_location_id: location.id, p_programme_id: programme.id });
  const mode = modeData === "automatic" ? "automatic" : "request";

  // 6. Confirm
  const at = one(sp, "at");
  if (at && !Number.isNaN(Date.parse(at))) {
    const start = new Date(at).toISOString();
    const end = new Date(Date.parse(start) + programme.default_duration_minutes * 60000).toISOString();
    const { data: coachPrice } = await supabase.from("coach_prices").select("price_myr").eq("coach_id", coach.id).eq("programme_id", programme.id).maybeSingle();
    const price = (programme.max_participants === 1 ? coachPrice?.price_myr : undefined) ?? programme.programme_locations.find((pl) => pl.location_id === location.id)?.price_myr ?? programme.base_price_myr;
    const terms = moving ? null : await currentTermsRef();
    return (
      <>
        <BackLink href={step({ week: weekStart(ymdOf(start, tz)) })} label="Choose another time" />
        {header}
        <Card className="max-w-xl">
          <CardBody className="space-y-4">
            <dl className="grid grid-cols-[6.5rem_1fr] gap-y-2 text-sm">
              <dt className="text-slate">When</dt>
              <dd className="font-semibold">{dayLabel(ymdOf(start, tz), { weekday: "long" })} · {timeRange(start, end, tz)}</dd>
              <dt className="text-slate">Lesson</dt>
              <dd>{programme.name}</dd>
              <dt className="text-slate">Coach</dt>
              <dd>{coach.display_name}</dd>
              <dt className="text-slate">Where</dt>
              <dd>{location.name}</dd>
              <dt className="text-slate">For</dt>
              <dd>{student.first_name} {student.last_name}</dd>
              {!moving && (
                <>
                  <dt className="text-slate">Price</dt>
                  <dd>{price !== null ? `${formatMYR(price)} — or one credit if you hold a package for this lesson` : "The academy will confirm"}</dd>
                  <dt className="text-slate">Cancelling</dt>
                  <dd>
                    Free up to {policy.cancelHours} hours before.
                    {policy.lateFeePercent > 0 && price !== null && Number(price) > 0
                      ? ` Later, a single lesson is charged ${policy.lateFeePercent}% (${formatMYR(Math.round(Number(price) * policy.lateFeePercent) / 100)}).`
                      : ""}
                  </dd>
                </>
              )}
            </dl>
            <Alert tone={mode === "automatic" ? "success" : "info"}>
              {mode === "automatic"
                ? "This time is confirmed as soon as you book."
                : `${coach.display_name} approves each booking. You will see the answer in ${portal === "student" ? "My bookings" : "Bookings"}.`}
            </Alert>
            <ConfirmSlotForm
              mode={mode}
              showNote={!moving}
              terms={terms ? { ...terms, feePercent: policy.lateFeePercent } : undefined}
              hidden={{
                student_id: student.id,
                coach_id: coach.id,
                location_id: location.id,
                programme_id: programme.id,
                starts_at: start,
                done,
                ...(moving ? { reschedule_id: moving.id } : {}),
              }}
            />
          </CardBody>
        </Card>
      </>
    );
  }

  // 5. When
  const thisWeek = weekStart(today);
  const lastDay = addDays(today, policy.advanceDays);
  const requested = one(sp, "week");
  let week = isYmd(requested) && requested >= thisWeek && requested <= lastDay ? weekStart(requested) : thisWeek;
  if (!isYmd(requested)) {
    const first = await firstFreeSlot(coach.id, location.id, programme.id, today, lastDay);
    if (first) week = weekStart(ymdOf(first, tz));
  }
  const from = week < today ? today : week;
  const to = addDays(week, 6);
  const { data: slotData, error: slotError } = await supabase.rpc("get_available_slots", {
    p_coach_id: coach.id,
    p_location_id: location.id,
    p_programme_id: programme.id,
    p_from: from,
    p_to: to,
  });
  type Slot = { starts_at: string; ends_at: string; session_id: string | null; spots_left: number | null };
  const slots = ((slotData ?? []) as Slot[]).filter((s) => !moving || s.starts_at !== new Date(moving.starts_at).toISOString());
  const dayList = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  // Nothing this week: point at the next free time instead of a blank week.
  const later = slots.length === 0 && addDays(week, 7) <= lastDay ? await firstFreeSlot(coach.id, location.id, programme.id, addDays(week, 7), lastDay) : null;
  const anyEarlier = slots.length === 0 && !later && week > today ? await firstFreeSlot(coach.id, location.id, programme.id, today, addDays(week, -1)) : null;

  return (
    <>
      {moving && <BackLink href={done} label="Bookings" />}
      {header}
      {crumbs}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">
          {dayLabel(week)} – {dayLabel(to)}
        </h2>
        <div className="flex items-center gap-2">
          {mode === "automatic" ? <Badge tone="success">Instant confirmation</Badge> : <Badge>Coach approves</Badge>}
          {week > thisWeek ? (
            <Link href={step({ week: addDays(week, -7) })} className={buttonClass("ghost", "sm")} aria-label="Previous week">
              <ChevronLeft className="h-4 w-4" />
            </Link>
          ) : (
            <span className={cn(buttonClass("ghost", "sm"), "opacity-40")} aria-hidden="true"><ChevronLeft className="h-4 w-4" /></span>
          )}
          {addDays(week, 7) <= lastDay ? (
            <Link href={step({ week: addDays(week, 7) })} className={buttonClass("ghost", "sm")} aria-label="Next week">
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : (
            <span className={cn(buttonClass("ghost", "sm"), "opacity-40")} aria-hidden="true"><ChevronRight className="h-4 w-4" /></span>
          )}
        </div>
      </div>
      {slotError && <Alert tone="danger" className="mb-4">Could not load times: {slotError.message}</Alert>}
      <Card>
        {slots.length === 0 && (later || anyEarlier) ? (
          <EmptyState
            icon={CalendarDays}
            title="No free times this week"
            description={`Next free time: ${dayLabel(ymdOf((later ?? anyEarlier)!, tz), { weekday: "long" })}, ${timeOf((later ?? anyEarlier)!, tz)}.`}
            action={
              <ButtonLink href={step({ week: weekStart(ymdOf((later ?? anyEarlier)!, tz)) })} variant="secondary">
                Go to that week
              </ButtonLink>
            }
          />
        ) : slots.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title={`${coach.display_name} has no open times`}
            description={
              moving
                ? `Nothing free in the next ${policy.advanceDays} days. Please contact the academy to change this lesson.`
                : `Nothing free in the next ${policy.advanceDays} days. Choose another coach, or ask the academy.`
            }
            action={moving ? undefined : <ButtonLink href={step({ coach: undefined, week: undefined })} variant="secondary">Choose another coach</ButtonLink>}
          />
        ) : (
          <div className="divide-y divide-mist">
            {dayList.map((ymd) => {
              const daySlots = slots.filter((s) => ymdOf(s.starts_at, tz) === ymd);
              if (daySlots.length === 0) return null;
              return (
                <section key={ymd} className="px-5 py-4">
                  <h3 className="mb-2.5 text-sm font-semibold">{dayLabel(ymd, { weekday: "long" })}</h3>
                  <ul className="flex flex-wrap gap-2">
                    {daySlots.map((s) => (
                      <li key={s.starts_at}>
                        <Link
                          href={step({ at: s.starts_at })}
                          className="inline-flex flex-col items-center rounded-xl border border-mist bg-white px-3.5 py-2 text-sm font-semibold tabular-nums transition hover:border-ink"
                        >
                          {timeOf(s.starts_at, tz)}
                          {s.session_id && <span className="text-[0.68rem] font-normal text-slate">group · {s.spots_left} left</span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate">Times are shown in the location&apos;s time zone. <TextLink href={done}>See my bookings</TextLink></p>
    </>
  );
}
