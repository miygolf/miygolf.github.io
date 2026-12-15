import Link from "next/link";
import { Download } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { addDays, isYmd, todayYmd } from "@/features/booking/time";
import { STAGES } from "@/features/coaching/constants";
import { can } from "@/lib/auth/access";
import type { StaffPageProps } from "@/lib/auth/staff";
import { friendlyError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { formatMYR } from "@/lib/utils";
import { BarList, ColumnChart } from "./charts";
import { BRAND } from "@/lib/brand";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);

type Report = {
  finance: boolean;
  lessons: Record<"total" | "requested" | "confirmed" | "completed" | "no_show" | "cancelled" | "late_cancelled" | "rejected" | "students", number>;
  attendance: Record<"present" | "late" | "absent" | "excused", number>;
  by_coach: { name: string; completed: number; no_show: number; cancelled: number; students: number }[];
  by_programme: { name: string; completed: number; booked: number }[];
  by_location: { name: string; completed: number; students: number }[];
  weekly: { week: string; completed: number; received: number | null }[];
  students: { active: number; juniors: number; new: number; stages: Record<string, number> };
  packages: Record<"sold" | "credits_sold" | "credits_used" | "credits_expired" | "expiring_30d", number>;
  money: null | {
    received: number;
    payments: number;
    refunded: number;
    awaiting_count: number;
    awaiting_amount: number;
    coach_pay: number;
    by_method: { name: string; amount: number; payments: number }[];
  };
};

const n = new Intl.NumberFormat("en-MY");
const dayMonth = (ymd: string) => new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

/** Resolves the period from the query string; defaults to this month. */
export function reportPeriod(sp: SP) {
  const today = todayYmd();
  const monthStart = `${today.slice(0, 8)}01`;
  let from = one(sp, "from");
  let to = one(sp, "to");
  if (!isYmd(from)) from = monthStart;
  if (!isYmd(to)) to = today;
  const loc = one(sp, "location");
  const location = loc && /^[0-9a-f-]{36}$/i.test(loc) ? loc : "";
  return { from, to, location };
}

function presets() {
  const today = todayYmd();
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDays(monthStart, -1);
  const lastMonthStart = `${lastMonthEnd.slice(0, 8)}01`;
  return [
    { label: "This month", from: monthStart, to: today },
    { label: "Last month", from: lastMonthStart, to: lastMonthEnd },
    { label: "Last 90 days", from: addDays(today, -89), to: today },
    { label: "This year", from: `${today.slice(0, 4)}-01-01`, to: today },
  ];
}

export async function ReportsPage({ access, base, sp }: StaffPageProps & { sp: SP }) {
  const { from, to, location } = reportPeriod(sp);
  const supabase = await createClient();
  const [{ data, error }, { data: locations }] = await Promise.all([
    supabase.rpc("report_overview", { p_from: from, p_to: to, p_location_id: location || null }),
    supabase.from("locations").select("id, name").order("name"),
  ]);
  const r = data as Report | null;
  const q = new URLSearchParams({ from, to, ...(location ? { location } : {}) }).toString();
  const locName = (locations ?? []).find((l) => l.id === location)?.name;

  const exports = [
    { kind: "bookings", label: "Lessons & attendance", show: true },
    { kind: "students", label: "Students", show: can(access, "students.view") },
    { kind: "packages", label: "Packages sold", show: can(access, "packages.view") || can(access, "packages.manage") },
    { kind: "payments", label: "Payments", show: Boolean(r?.finance) },
    { kind: "coach-pay", label: "Coach pay", show: can(access, "finance.view") },
  ].filter((e) => e.show);

  return (
    <>
      <PageHeader eyebrow="Academy" title="Reports" description={`${dayMonth(from)} – ${dayMonth(to)} ${to.slice(0, 4)}${locName ? ` · ${locName}` : " · all locations"}`} />

      <Card className="mb-6">
        <CardBody className="space-y-4">
          <form method="get" className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1.3fr_auto]">
            <Field label="From" htmlFor="r-from">
              <Input id="r-from" name="from" type="date" defaultValue={from} required />
            </Field>
            <Field label="To" htmlFor="r-to">
              <Input id="r-to" name="to" type="date" defaultValue={to} required />
            </Field>
            <Field label="Location" htmlFor="r-loc">
              <Select id="r-loc" name="location" defaultValue={location}>
                <option value="">All locations</option>
                {(locations ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="secondary">
              Show
            </Button>
          </form>
          <div className="flex flex-wrap gap-2">
            {presets().map((p) => (
              <Link
                key={p.label}
                href={`${base}/reports?${new URLSearchParams({ from: p.from, to: p.to, ...(location ? { location } : {}) })}`}
                className={buttonClass(p.from === from && p.to === to ? "secondary" : "ghost", "sm")}
              >
                {p.label}
              </Link>
            ))}
          </div>
        </CardBody>
      </Card>

      {error || !r ? (
        <Alert tone="danger">{error ? friendlyError(error) : "The report could not be loaded."}</Alert>
      ) : (
        <ReportBody r={r} locationFiltered={Boolean(location)} />
      )}

      {r && (
        <Card className="mt-6">
          <CardHeader title="Export (CSV)" description="Opens in Excel or Google Sheets. Uses the period and location above." />
          <CardBody className="flex flex-wrap gap-2">
            {exports.map((e) => (
              <a key={e.kind} href={`/api/export/${e.kind}?${q}`} className={buttonClass("secondary", "sm")} download data-testid={`export-${e.kind}`}>
                <Download className="h-4 w-4" aria-hidden="true" />
                {e.label}
              </a>
            ))}
          </CardBody>
        </Card>
      )}
    </>
  );
}

function ReportBody({ r, locationFiltered }: { r: Report; locationFiltered: boolean }) {
  const L = r.lessons;
  const A = r.attendance;
  const attended = A.present + A.late;
  const weekly = r.weekly.map((w) => ({ ...w, label: dayMonth(w.week) }));
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Lessons delivered" value={n.format(L.completed)} hint={`${n.format(L.students)} golfers coached`} />
        <StatCard label="Attendance" value={pct(attended, attended + A.absent)} hint={`${A.absent} absent · ${L.no_show} no-show${L.no_show === 1 ? "" : "s"}`} />
        <StatCard label="New students" value={n.format(r.students.new)} hint={`${n.format(r.students.active)} active now`} />
        {r.money ? (
          <StatCard label="Money received" value={formatMYR(r.money.received)} hint={`${r.money.payments} payments verified`} />
        ) : (
          <StatCard label="Packages sold" value={n.format(r.packages.sold)} hint={`${n.format(r.packages.credits_sold)} credits`} />
        )}
      </div>

      <div className={r.money ? "grid gap-6 lg:grid-cols-2" : "grid gap-6"}>
        <Card>
          <CardHeader title="Lessons delivered per week" description="Completed lessons, by the week they took place." />
          <CardBody>
            <ColumnChart
              label="Lessons delivered per week"
              empty="No lessons delivered in this period."
              data={weekly.map((w) => ({ label: w.label, value: w.completed, tip: `Week of ${w.label}: ${w.completed} lessons` }))}
            />
          </CardBody>
        </Card>
        {r.money && (
          <Card>
            <CardHeader title="Money received per week" description="Verified payments, by the day they were verified." />
            <CardBody>
              <ColumnChart
                money
                label="Money received per week"
                empty="No payments verified in this period."
                data={weekly.map((w) => ({ label: w.label, value: Number(w.received ?? 0), tip: `Week of ${w.label}: ${formatMYR(w.received ?? 0)}` }))}
              />
            </CardBody>
          </Card>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <Card>
          <CardHeader title="Bookings in this period" />
          <Table>
            <tbody>
              {[
                ["Completed", L.completed],
                ["Confirmed (still to come or to mark)", L.confirmed],
                ["Waiting for approval", L.requested],
                ["No-show", L.no_show],
                ["Cancelled", L.cancelled],
                ["…of which late cancellations", L.late_cancelled],
                ["Declined", L.rejected],
                ["Total", L.total],
              ].map(([k, v]) => (
                <TR key={k as string}>
                  <TD>{k}</TD>
                  <TD className="text-right tabular-nums">{n.format(v as number)}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader title={`Students by ${BRAND.short} stage`} description={`${n.format(r.students.active)} active · ${n.format(r.students.juniors)} juniors`} />
          <CardBody>
            <BarList
              label={`Active students by ${BRAND.short} stage`}
              rows={STAGES.map((s) => ({ name: s.label, value: r.students.stages[s.key] ?? 0, tip: `${s.label}: ${r.students.stages[s.key] ?? 0} students` }))}
            />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="By coach" />
        <Table>
          <THead>
            <tr>
              <TH>Coach</TH>
              <TH className="text-right">Delivered</TH>
              <TH className="text-right">Golfers</TH>
              <TH className="text-right">No-shows</TH>
              <TH className="text-right">Cancelled</TH>
            </tr>
          </THead>
          <tbody>
            {r.by_coach.length === 0 && (
              <TR>
                <TD colSpan={5} className="text-slate">
                  No lessons in this period.
                </TD>
              </TR>
            )}
            {r.by_coach.map((c) => (
              <TR key={c.name}>
                <TD className="font-medium">{c.name}</TD>
                <TD className="text-right tabular-nums">{c.completed}</TD>
                <TD className="text-right tabular-nums">{c.students}</TD>
                <TD className="text-right tabular-nums">{c.no_show}</TD>
                <TD className="text-right tabular-nums">{c.cancelled}</TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title="By programme" />
          <Table>
            <THead>
              <tr>
                <TH>Programme</TH>
                <TH className="text-right">Booked</TH>
                <TH className="text-right">Delivered</TH>
              </tr>
            </THead>
            <tbody>
              {r.by_programme.map((p) => (
                <TR key={p.name}>
                  <TD>{p.name}</TD>
                  <TD className="text-right tabular-nums">{p.booked}</TD>
                  <TD className="text-right tabular-nums">{p.completed}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </Card>
        {!locationFiltered && (
          <Card>
            <CardHeader title="By location" />
            <Table>
              <THead>
                <tr>
                  <TH>Location</TH>
                  <TH className="text-right">Delivered</TH>
                  <TH className="text-right">Golfers</TH>
                </tr>
              </THead>
              <tbody>
                {r.by_location.map((l) => (
                  <TR key={l.name}>
                    <TD>{l.name}</TD>
                    <TD className="text-right tabular-nums">{l.completed}</TD>
                    <TD className="text-right tabular-nums">{l.students}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </Card>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Packages & credits" description={locationFiltered ? "Packages are academy-wide (not per location)." : undefined} />
          <Table>
            <tbody>
              {[
                ["Packages sold", r.packages.sold],
                ["Credits sold", r.packages.credits_sold],
                ["Credits used for lessons", r.packages.credits_used],
                ["Credits lost to expiry", r.packages.credits_expired],
                ["Packages expiring in the next 30 days", r.packages.expiring_30d],
              ].map(([k, v]) => (
                <TR key={k as string}>
                  <TD>{k}</TD>
                  <TD className="text-right tabular-nums">{n.format(v as number)}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </Card>
        {r.money ? (
          <Card>
            <CardHeader title="Money" description={locationFiltered ? "Payments are academy-wide; coach pay is for this location." : undefined} />
            <Table>
              <tbody>
                <TR>
                  <TD>Received (verified)</TD>
                  <TD className="text-right tabular-nums">{formatMYR(r.money.received)}</TD>
                </TR>
                <TR>
                  <TD>Refunded</TD>
                  <TD className="text-right tabular-nums">{formatMYR(r.money.refunded)}</TD>
                </TR>
                <TR>
                  <TD>Waiting for verification now ({r.money.awaiting_count})</TD>
                  <TD className="text-right tabular-nums">{formatMYR(r.money.awaiting_amount)}</TD>
                </TR>
                <TR>
                  <TD>Coach pay earned for these lessons</TD>
                  <TD className="text-right tabular-nums">{formatMYR(r.money.coach_pay)}</TD>
                </TR>
                {r.money.by_method.map((m) => (
                  <TR key={m.name}>
                    <TD className="pl-8 text-slate">
                      {m.name} ({m.payments})
                    </TD>
                    <TD className="text-right tabular-nums text-slate">{formatMYR(m.amount)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </Card>
        ) : (
          <Alert tone="info">Money figures are shown to people with finance or payment access.</Alert>
        )}
      </div>
    </div>
  );
}
