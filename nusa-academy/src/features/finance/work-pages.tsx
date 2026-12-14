import Link from "next/link";
import { Banknote, CalendarDays, ClipboardCheck, FileText, MapPin, Settings2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { can } from "@/lib/auth/access";
import type { Access } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import { academyDayRange, formatDateTime, formatMYR } from "@/lib/utils";
import { ReasonAction } from "@/features/booking/forms";
import { approveStatementAction, generateStatementAction, markStatementPaidAction, recalculateAction } from "./actions";
import { MonthNav } from "./components";
import { ATTENDANCE_LABEL, EARNING_STATUS, PAY_RULE_LABEL, STATEMENT_STATUS, monthLabel } from "./constants";
import { AdjustEarningButton, AttendanceButtons, PayRuleForm } from "./forms";
import { coachList, earnings, payRules, personName, registerSessions, statements, type EarningRow } from "./queries";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isYm = (v?: string) => Boolean(v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v));

function dayRange(ymd: string, days: number) {
  const start = new Date(`${ymd}T00:00:00+08:00`);
  return { from: new Date(start.getTime() - (days - 1) * 86400000).toISOString(), to: new Date(start.getTime() + 86400000).toISOString() };
}

// =============================================================================
// Attendance register (coach: own lessons; staff: every coach)
// =============================================================================
export async function AttendancePage({ access, base, coachId, sp }: { access: Access; base: string; coachId?: string; sp: SP }) {
  const today = academyDayRange().ymd;
  const staff = !coachId;
  const coaches = staff ? await coachList() : [];
  const filterCoach = staff ? (GUID.test(one(sp, "coach") ?? "") ? one(sp, "coach") : undefined) : coachId;
  const day = one(sp, "day");
  const range = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? dayRange(day, 1) : dayRange(today, 7);
  const { rows, error } = await registerSessions({ ...range, coachId: filterCoach });
  const now = Date.now();
  const visible = rows.filter((s) => Date.parse(s.starts_at) <= now + 15 * 60000);
  const open = visible.filter((s) => s.bookings.some((b) => b.status === "confirmed"));
  const done = visible.filter((s) => !s.bookings.some((b) => b.status === "confirmed"));

  // Credits left per student (counts only — coaches never see prices).
  const ids = [...new Set(visible.flatMap((s) => s.bookings.map((b) => b.student_id)))];
  const supabase = await createClient();
  const credits = ids.length ? ((await supabase.rpc("student_credits", { p_student_ids: ids })).data ?? []) : [];
  const left = new Map((credits as { student_id: string; credits_left: number }[]).map((c) => [c.student_id, c.credits_left]));

  const card = (s: (typeof rows)[number]) => (
    <Card key={s.id}>
      <CardHeader
        title={
          <span>
            {formatDateTime(s.starts_at, { weekday: "short" })} · {s.programmes?.name}
          </span>
        }
        description={
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3" aria-hidden="true" /> {s.locations?.name}
            {staff && <> · {s.coaches?.display_name}</>}
          </span>
        }
        action={s.status === "completed" ? <Badge tone="success">Done</Badge> : undefined}
      />
      <ul className="divide-y divide-mist">
        {s.bookings.map((b) => {
          const mark = b.booking_attendance;
          const l = left.get(b.student_id);
          return (
            <li key={b.id} className="space-y-2 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex-1 font-medium">{personName(b.students)}</p>
                {mark && <Badge tone={ATTENDANCE_LABEL[mark.status]?.tone}>{ATTENDANCE_LABEL[mark.status]?.label}</Badge>}
                {mark?.credit_deducted && <Badge>1 credit used</Badge>}
                {!b.package_purchase_id && !mark?.credit_deducted && !(l && l > 0) && b.price_myr !== null && <Badge tone="warning">Pay per lesson</Badge>}
                {l !== undefined && <span className="text-xs text-slate">{l} credit{l === 1 ? "" : "s"} left</span>}
              </div>
              <AttendanceButtons bookingId={b.id} current={mark?.status} notes={mark?.notes} />
              {!staff && mark && ["present", "late"].includes(mark.status) && (
                <Link href={`/coach/students/${b.student_id}?tab=notes&booking=${b.id}`} className="inline-block text-sm underline">
                  Lesson notes
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );

  return (
    <>
      <PageHeader
        eyebrow={staff ? "Attendance" : "My lessons"}
        title="Attendance"
        description="Mark each student after the lesson. Present and late use one credit; a no-show uses one only if the academy charges no-shows; excused never does. You can correct a mark until the coach's pay for it is approved."
      />
      <form className="mb-6 flex flex-wrap items-end gap-3" method="get">
        <label className="text-sm">
          <span className="mb-1.5 block font-medium">Day</span>
          <input type="date" name="day" defaultValue={day ?? ""} max={today} className="h-11 rounded-xl border border-mist bg-white px-3" />
        </label>
        {staff && (
          <label className="min-w-48 text-sm">
            <span className="mb-1.5 block font-medium">Coach</span>
            <Select name="coach" defaultValue={filterCoach ?? ""}>
              <option value="">All coaches</option>
              {coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name}
                </option>
              ))}
            </Select>
          </label>
        )}
        <button type="submit" className="h-11 rounded-xl border border-mist bg-white px-4 text-sm font-medium hover:border-silver">
          Show
        </button>
        {day && (
          <Link href={base} className="h-11 px-2 py-3 text-sm text-slate underline-offset-2 hover:underline">
            Last 7 days
          </Link>
        )}
      </form>
      {error && <Alert tone="danger" className="mb-6">Could not load lessons: {error}</Alert>}
      {visible.length === 0 ? (
        <Card>
          <EmptyState icon={ClipboardCheck} title="No lessons to mark" description={day ? "No booked lessons on that day." : "Lessons from the last 7 days appear here once they start."} />
        </Card>
      ) : (
        <div className="space-y-8">
          {open.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate uppercase">To mark ({open.length})</h2>
              <div className="grid gap-4 xl:grid-cols-2">{open.map(card)}</div>
            </section>
          )}
          {done.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate uppercase">Marked</h2>
              <div className="grid gap-4 xl:grid-cols-2">{done.map(card)}</div>
            </section>
          )}
        </div>
      )}
    </>
  );
}

// =============================================================================
// Coach pay (staff): month overview, rules, statements
// =============================================================================
function lessonLine(e: EarningRow) {
  const s = e.lesson_sessions;
  return (
    <>
      <span className="font-medium">{s ? formatDateTime(s.starts_at, { weekday: "short" }) : "Lesson"}</span> · {s?.programmes?.name}
      {e.bookings?.students && <> · {personName(e.bookings.students)}</>}
      <span className="text-slate"> · {s?.locations?.name}</span>
    </>
  );
}

export async function CoachPayPage({ access, base, sp }: { access: Access; base: string; sp: SP }) {
  const current = academyDayRange().ymd.slice(0, 7);
  const ym = isYm(one(sp, "month")) ? one(sp, "month")! : current;
  const month = `${ym}-01`;
  const [coaches, lines, sts] = await Promise.all([coachList(), earnings({ month }), statements({ month })]);
  const manage = can(access, "coach_pay.manage");
  const total = lines.rows.reduce((s, e) => s + Number(e.amount_myr), 0);
  const noRule = lines.rows.filter((e) => e.calculation?.startsWith("No pay rule")).length;
  const rows = coaches
    .map((c) => {
      const mine = lines.rows.filter((e) => e.coach_id === c.id);
      return {
        ...c,
        lessons: new Set(mine.map((e) => e.session_id)).size,
        amount: mine.reduce((s, e) => s + Number(e.amount_myr), 0),
        statement: sts.rows.find((s) => s.coach_id === c.id),
      };
    })
    .filter((c) => c.is_active || c.lessons > 0 || c.statement);
  return (
    <>
      <PageHeader
        eyebrow="Coach pay"
        title="Coach pay"
        description="Earnings are worked out from each attended lesson and the pay rules. Build a statement per coach, check it, approve it, then mark it paid."
        actions={
          <ButtonLink href={`${base}/coach-pay/rules`} variant="secondary">
            <Settings2 className="h-4 w-4" /> Pay rules
          </ButtonLink>
        }
      />
      <MonthNav month={month} label={monthLabel(month)} href={(m) => `${base}/coach-pay?month=${m}`} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 max-lg:[&>*:last-child:nth-child(odd)]:col-span-2">
        <StatCard label="Earned this month" value={formatMYR(total)} icon={Banknote} />
        <StatCard label="Paid lessons" value={new Set(lines.rows.map((e) => e.session_id)).size} icon={CalendarDays} />
        <StatCard label="Without a pay rule" value={noRule} hint={noRule ? "Add a rule, then recalculate" : undefined} icon={Settings2} />
      </div>
      <Card className="mt-6">
        {rows.length === 0 ? (
          <EmptyState icon={Banknote} title="No coaches yet" />
        ) : (
          <ul className="divide-y divide-mist">
            {rows.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.display_name}</p>
                  <p className="text-sm text-slate">
                    {c.lessons} lesson{c.lessons === 1 ? "" : "s"} · {formatMYR(c.amount)}
                  </p>
                </div>
                {c.statement && <Badge tone={STATEMENT_STATUS[c.statement.status]?.tone}>{STATEMENT_STATUS[c.statement.status]?.label}</Badge>}
                {c.statement ? (
                  <ButtonLink href={`${base}/coach-pay/statements/${c.statement.id}`} size="sm" variant="secondary">
                    Open statement
                  </ButtonLink>
                ) : manage && month <= `${current}-01` ? (
                  <ConfirmAction
                    trigger="Build statement"
                    confirm={false}
                    action={generateStatementAction}
                    hidden={{ coach_id: c.id, month, done: `${base}/coach-pay` }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {!manage && <Alert tone="info" className="mt-6">View only. Building and approving statements needs “Manage coach remuneration”.</Alert>}
    </>
  );
}

export async function PayRulesPage({ access, base }: { access: Access; base: string }) {
  const supabase = await createClient();
  const [rules, coaches, programmes, locations] = await Promise.all([
    payRules(),
    coachList(),
    supabase.from("programmes").select("id, name").order("sort_order").order("name"),
    supabase.from("locations").select("id, name").order("name"),
  ]);
  const manage = can(access, "coach_pay.manage");
  const monthStart = `${academyDayRange().ymd.slice(0, 7)}-01`;
  const opts = { coaches, programmes: programmes.data ?? [], locations: locations.data ?? [] };
  return (
    <>
      <BackLink href={`${base}/coach-pay`} label="Coach pay" />
      <PageHeader
        eyebrow="Coach pay"
        title="Pay rules"
        description="Each lesson uses one rule: the lowest priority number first, then the most specific (coach, then programme, then location), then the newest. A rule covers lessons from its start date."
      />
      {manage && (
        <Card className="mb-6">
          <CardHeader title="Add a rule" />
          <CardBody>
            <PayRuleForm {...opts} defaultFrom={monthStart} />
          </CardBody>
        </Card>
      )}
      {rules.rows.length === 0 ? (
        <Card>
          <EmptyState icon={Settings2} title="No pay rules yet" description="Start with an academy default (every coach), then add coach or programme rules." />
        </Card>
      ) : (
        <div className="space-y-4">
          {rules.rows.map((r) => (
            <Card key={r.id}>
              <CardHeader
                title={
                  <span>
                    {PAY_RULE_LABEL[r.rule_type]} ·{" "}
                    {r.rule_type === "percentage" ? `${Number(r.percentage)}%` : r.rule_type === "custom" ? "set by hand" : formatMYR(r.amount_myr)}
                  </span>
                }
                description={
                  <>
                    {r.coaches?.display_name ?? "Every coach"} · {r.programmes?.name ?? "any programme"} · {r.locations?.name ?? "any location"} · from {r.effective_from}
                    {r.effective_to && ` to ${r.effective_to}`} · priority {r.priority}
                  </>
                }
                action={!r.is_active ? <Badge>Not in use</Badge> : undefined}
              />
              {manage && (
                <CardBody>
                  <details>
                    <summary className="cursor-pointer text-sm font-medium">Edit</summary>
                    <div className="mt-4">
                      <PayRuleForm {...opts} rule={r} defaultFrom={monthStart} />
                    </div>
                  </details>
                </CardBody>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

/** One monthly statement: staff (approve / pay / change lines) or the coach (read-only). */
export async function StatementPage({ access, base, id, back }: { access: Access; base: string; id: string; back: { href: string; label: string } }) {
  const { rows } = await statements({ id });
  const st = rows[0];
  if (!st) {
    return (
      <>
        <BackLink {...back} />
        <Card>
          <EmptyState icon={FileText} title="Statement not found" />
        </Card>
      </>
    );
  }
  const lines = await earnings({ statementId: st.id });
  const manage = can(access, "coach_pay.manage") && base !== "/coach";
  const draft = st.status === "draft";
  return (
    <>
      <BackLink {...back} />
      <PageHeader
        eyebrow={st.coaches?.display_name ?? "Coach"}
        title={`Statement · ${monthLabel(st.period_month)}`}
        description={`${st.lesson_count} lesson${st.lesson_count === 1 ? "" : "s"} · ${formatMYR(st.total_myr)}`}
        actions={<Badge tone={STATEMENT_STATUS[st.status]?.tone}>{STATEMENT_STATUS[st.status]?.label}</Badge>}
      />
      <div className="mb-6 flex flex-wrap gap-2">
        <a href={`/statements/${st.id}`} target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-mist bg-white px-3 text-sm font-medium hover:border-silver">
          <FileText className="h-4 w-4" aria-hidden="true" /> PDF
        </a>
        {manage && draft && (
          <>
            <ConfirmAction trigger="Recalculate" confirm={false} action={recalculateAction} hidden={{ coach_id: st.coach_id, month: st.period_month }} />
            <ConfirmAction
              trigger="Approve"
              triggerVariant="primary"
              title="Approve this statement?"
              description="The coach is told. Lessons on it can no longer change attendance."
              confirmLabel="Approve"
              action={approveStatementAction}
              hidden={{ statement_id: st.id }}
            />
          </>
        )}
        {manage && st.status === "approved" && (
          <ReasonAction
            trigger="Mark as paid"
            triggerVariant="primary"
            title="Mark this statement paid?"
            label="Payment note"
            placeholder="e.g. Bank transfer 30 Dec"
            confirmLabel="Mark paid"
            action={markStatementPaidAction}
            hidden={{ statement_id: st.id }}
          />
        )}
      </div>
      {st.notes && <Alert tone="info" className="mb-6">{st.notes}</Alert>}
      <Card>
        {lines.rows.length === 0 ? (
          <EmptyState icon={Banknote} title="No paid lessons" description="Lessons appear once attendance is marked." />
        ) : (
          <>
            <ul className="divide-y divide-mist md:hidden">
              {lines.rows.map((e) => (
                <li key={e.id} className="px-5 py-3.5 text-sm">
                  <div className="flex items-start gap-3">
                    <p className="min-w-0 flex-1">{lessonLine(e)}</p>
                    <span className="font-semibold tabular-nums">{formatMYR(e.amount_myr)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate">
                    {e.calculation}
                    {e.adjusted_reason && ` · changed: ${e.adjusted_reason}`}
                  </p>
                  {manage && draft && e.status === "pending" && <AdjustEarningButton earningId={e.id} amount={e.amount_myr} />}
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Lesson</TH>
                    <TH>How</TH>
                    <TH className="text-right">Amount</TH>
                    {manage && draft && <TH />}
                  </tr>
                </THead>
                <tbody>
                  {lines.rows.map((e) => (
                    <TR key={e.id}>
                      <TD className="text-sm">{lessonLine(e)}</TD>
                      <TD className="text-sm text-slate">
                        {e.calculation}
                        {e.adjusted_reason && <span className="block text-xs">changed: {e.adjusted_reason}</span>}
                      </TD>
                      <TD className="text-right font-medium tabular-nums">{formatMYR(e.amount_myr)}</TD>
                      {manage && draft && <TD>{e.status === "pending" && <AdjustEarningButton earningId={e.id} amount={e.amount_myr} />}</TD>}
                    </TR>
                  ))}
                </tbody>
              </Table>
            </div>
          </>
        )}
      </Card>
    </>
  );
}

// =============================================================================
// Coach portal: my earnings
// =============================================================================
export async function CoachEarningsPage({ access, sp }: { access: Access; sp: SP }) {
  const coachId = access.coach_id!;
  const current = academyDayRange().ymd.slice(0, 7);
  const ym = isYm(one(sp, "month")) ? one(sp, "month")! : current;
  const month = `${ym}-01`;
  const [lines, sts, rules] = await Promise.all([earnings({ coachId, month }), statements({ coachId }), payRules(coachId)]);
  const total = lines.rows.reduce((s, e) => s + Number(e.amount_myr), 0);
  return (
    <>
      <PageHeader eyebrow="My pay" title="Earnings" description="Worked out from your attended lessons and your pay rules. The academy approves a statement each month." />
      <MonthNav month={month} label={monthLabel(month)} href={(m) => `/coach/earnings?month=${m}`} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard label="This month so far" value={formatMYR(total)} icon={Banknote} />
        <StatCard label="Paid lessons" value={new Set(lines.rows.map((e) => e.session_id)).size} icon={CalendarDays} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <Card>
          <CardHeader title="Lessons" />
          {lines.rows.length === 0 ? (
            <EmptyState icon={Banknote} title="Nothing yet this month" description="Mark attendance after each lesson to see it here." />
          ) : (
            <ul className="divide-y divide-mist">
              {lines.rows.map((e) => (
                <li key={e.id} className="flex items-start gap-3 px-5 py-3.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <p>{lessonLine(e)}</p>
                    <p className="text-xs text-slate">{e.calculation}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular-nums">{formatMYR(e.amount_myr)}</p>
                    <Badge tone={EARNING_STATUS[e.status]?.tone}>{EARNING_STATUS[e.status]?.label}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Statements" />
            {sts.rows.length === 0 ? (
              <EmptyState icon={FileText} title="No statements yet" />
            ) : (
              <ul className="divide-y divide-mist">
                {sts.rows.map((s) => (
                  <li key={s.id}>
                    <Link href={`/coach/earnings/${s.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-paper/60">
                      <span className="flex-1 text-sm font-medium">{monthLabel(s.period_month)}</span>
                      <span className="text-sm tabular-nums">{formatMYR(s.total_myr)}</span>
                      <Badge tone={STATEMENT_STATUS[s.status]?.tone}>{STATEMENT_STATUS[s.status]?.label}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="My pay rules" />
            <CardBody>
              {rules.rows.filter((r) => r.is_active).length === 0 ? (
                <p className="text-sm text-slate">None yet — the academy sets these.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {rules.rows
                    .filter((r) => r.is_active)
                    .map((r) => (
                      <li key={r.id}>
                        <span className="font-medium">
                          {PAY_RULE_LABEL[r.rule_type]} · {r.rule_type === "percentage" ? `${Number(r.percentage)}%` : r.rule_type === "custom" ? "set by hand" : formatMYR(r.amount_myr)}
                        </span>
                        <span className="block text-xs text-slate">
                          {r.coach_id ? "You" : "Academy default"} · {r.programmes?.name ?? "any programme"} · {r.locations?.name ?? "any location"}
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
