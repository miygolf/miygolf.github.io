import { NextResponse } from "next/server";
import { addDays, isYmd, timeOf, todayYmd, ymdOf, zonedIso } from "@/features/booking/time";
import { toCsv } from "@/features/reports/csv";
import { can, getAccess } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { BRAND } from "@/lib/brand";

// Exports run as the signed-in person: Row Level Security decides which rows
// they see, and each export also needs its own permission.
export const dynamic = "force-dynamic";

const MAX_ROWS = 20000;
const PAGE = 1000;
type Row = Record<string, unknown>;
type Q = { range: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };

async function fetchAll(make: () => Q): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await make().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as Row[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const obj = (v: unknown) => (v ?? {}) as Row;
const name = (v: unknown) => {
  const r = obj(v);
  return [r.first_name, r.last_name].filter(Boolean).join(" ");
};
const day = (v: unknown) => (typeof v === "string" ? ymdOf(v) : "");
const time = (v: unknown) => (typeof v === "string" ? timeOf(v) : "");

export async function GET(request: Request, ctx: { params: Promise<{ kind: string }> }) {
  const access = await getAccess();
  if (!access) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!can(access, "reports.generate")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });

  const { kind } = await ctx.params;
  const url = new URL(request.url);
  const today = todayYmd();
  const fromQ = url.searchParams.get("from");
  const toQ = url.searchParams.get("to");
  const from = isYmd(fromQ) ? fromQ : `${today.slice(0, 8)}01`;
  const to = isYmd(toQ) ? toQ : today;
  if (to < from || addDays(from, 366) < to) return NextResponse.json({ error: "Choose a period of up to one year" }, { status: 400 });
  const locQ = url.searchParams.get("location") ?? "";
  const location = /^[0-9a-f-]{36}$/i.test(locQ) ? locQ : null;
  const start = zonedIso(from, "00:00");
  const end = zonedIso(addDays(to, 1), "00:00");

  const supabase = await createClient();
  let header: string[] = [];
  let rows: unknown[][] = [];

  try {
    switch (kind) {
      case "bookings": {
        const data = await fetchAll(() => {
          let q = supabase
            .from("bookings")
            .select(
              "starts_at, ends_at, status, method, is_late_cancellation, price_myr, cancellation_reason, rejection_reason, students(first_name, last_name), coaches(display_name), programmes(name), locations(name), booking_attendance(status)",
            )
            .gte("starts_at", start)
            .lt("starts_at", end)
            .order("starts_at");
          if (location) q = q.eq("location_id", location);
          return q as unknown as Q;
        });
        header = ["Date", "Start", "End", "Student", "Coach", "Programme", "Location", "Status", "Attendance", "Late cancellation", "How booked", "Lesson price (RM)", "Reason"];
        rows = data.map((b) => [
          day(b.starts_at), time(b.starts_at), time(b.ends_at), name(b.students), obj(b.coaches).display_name, obj(b.programmes).name,
          obj(b.locations).name, b.status, obj(b.booking_attendance).status ?? "", b.is_late_cancellation ? "yes" : "", b.method,
          b.price_myr ?? "", b.cancellation_reason ?? b.rejection_reason ?? "",
        ]);
        break;
      }
      case "students": {
        if (!can(access, "students.view")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
        const data = await fetchAll(() => {
          let q = supabase
            .from("students")
            .select("first_name, last_name, status, is_junior, nusa_stage, experience_level, handicap, created_at, locations(name)")
            .order("first_name");
          if (location) q = q.eq("home_location_id", location);
          return q as unknown as Q;
        });
        header = ["First name", "Last name", "Status", "Junior", `${BRAND.short} stage`, "Experience", "Handicap", "Home location", "Joined", "Joined in period"];
        rows = data.map((s) => [
          s.first_name, s.last_name, s.status, s.is_junior ? "yes" : "no", s.nusa_stage, s.experience_level, s.handicap ?? "",
          obj(s.locations).name ?? "", day(s.created_at), String(s.created_at) >= start && String(s.created_at) < end ? "yes" : "",
        ]);
        break;
      }
      case "packages": {
        if (!can(access, "packages.view") && !can(access, "packages.manage")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
        const data = await fetchAll(
          () =>
            supabase
              .from("package_purchases")
              .select("created_at, package_name, price_myr, credits_total, status, starts_at, expires_at, students(first_name, last_name)")
              .gte("created_at", start)
              .lt("created_at", end)
              .order("created_at") as unknown as Q,
        );
        header = ["Bought", "Student", "Package", "Price (RM)", "Credits", "Status", "Starts", "Expires"];
        rows = data.map((p) => [day(p.created_at), name(p.students), p.package_name, p.price_myr, p.credits_total, p.status, day(p.starts_at), day(p.expires_at)]);
        break;
      }
      case "payments": {
        if (!can(access, "finance.view") && !can(access, "payments.view")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
        const data = await fetchAll(
          () =>
            supabase
              .from("payments")
              .select("created_at, verified_at, amount_myr, status, reference, receipt_number, rejection_reason, students(first_name, last_name), payment_methods(name), package_purchases(package_name)")
              .gte("created_at", start)
              .lt("created_at", end)
              .order("created_at") as unknown as Q,
        );
        header = ["Submitted", "Verified", "Receipt no.", "Student", "Amount (RM)", "Method", "Status", "Reference", "For", "Note"];
        rows = data.map((p) => [
          day(p.created_at), day(p.verified_at), p.receipt_number ?? "", name(p.students), p.amount_myr, obj(p.payment_methods).name,
          p.status, p.reference ?? "", obj(p.package_purchases).package_name ?? "Lesson", p.rejection_reason ?? "",
        ]);
        break;
      }
      case "coach-pay": {
        if (!can(access, "finance.view")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
        const data = await fetchAll(() => {
          let q = supabase
            .from("coach_earnings")
            .select("amount_myr, status, calculation, period_month, coaches(display_name), lesson_sessions!inner(starts_at, location_id, programmes(name), locations(name))")
            .gte("lesson_sessions.starts_at", start)
            .lt("lesson_sessions.starts_at", end)
            .neq("status", "void")
            .order("period_month");
          if (location) q = q.eq("lesson_sessions.location_id", location);
          return q as unknown as Q;
        });
        header = ["Lesson date", "Coach", "Programme", "Location", "Amount (RM)", "Status", "How it was worked out", "Pay month"];
        rows = data.map((e) => {
          const s = obj(e.lesson_sessions);
          return [day(s.starts_at), obj(e.coaches).display_name, obj(s.programmes).name, obj(s.locations).name, e.amount_myr, e.status, e.calculation ?? "", String(e.period_month ?? "").slice(0, 7)];
        });
        break;
      }
      default:
        return NextResponse.json({ error: "Unknown export" }, { status: 404 });
    }
  } catch {
    return NextResponse.json({ error: "The export could not be made" }, { status: 500 });
  }

  return new NextResponse(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${BRAND.fileSlug}-${kind}-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
