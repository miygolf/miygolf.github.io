import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { BookingStatus } from "./constants";
import { addDays } from "./time";

type Named = { name: string } | null;

export type BookingRow = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  method: string;
  student_id: string;
  coach_id: string;
  location_id: string;
  programme_id: string;
  session_id: string | null;
  price_myr: number | null;
  package_purchase_id: string | null;
  student_note: string | null;
  rejection_reason: string | null;
  cancellation_reason: string | null;
  is_late_cancellation: boolean;
  late_fee_percent: number | null;
  rescheduled_from_id: string | null;
  created_at: string;
  students: { first_name: string; last_name: string; is_junior: boolean } | null;
  coaches: { display_name: string } | null;
  locations: (Named & { timezone: string }) | null;
  programmes: Named;
};

const BOOKING_COLS =
  "id, starts_at, ends_at, status, method, student_id, coach_id, location_id, programme_id, session_id, price_myr, package_purchase_id, student_note, rejection_reason, cancellation_reason, is_late_cancellation, late_fee_percent, rescheduled_from_id, created_at, students(first_name, last_name, is_junior), coaches(display_name), locations(name, timezone), programmes(name)";

export const studentName = (b: { students: { first_name: string; last_name: string } | null }) =>
  b.students ? `${b.students.first_name} ${b.students.last_name}`.trim() : "Student";

/** Bookings the caller may see (RLS decides), optionally narrowed. */
export async function listBookings(filter: {
  id?: string;
  from?: string;
  to?: string;
  statuses?: BookingStatus[];
  coachId?: string;
  locationId?: string;
  studentIds?: string[];
  ascending?: boolean;
  limit?: number;
}) {
  const supabase = await createClient();
  let q = supabase.from("bookings").select(BOOKING_COLS);
  if (filter.id) q = q.eq("id", filter.id);
  if (filter.from) q = q.gte("starts_at", filter.from);
  if (filter.to) q = q.lt("starts_at", filter.to);
  if (filter.statuses) q = q.in("status", filter.statuses);
  if (filter.coachId) q = q.eq("coach_id", filter.coachId);
  if (filter.locationId) q = q.eq("location_id", filter.locationId);
  if (filter.studentIds) q = q.in("student_id", filter.studentIds.length ? filter.studentIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q.order("starts_at", { ascending: filter.ascending ?? true }).limit(filter.limit ?? 500);
  return { rows: (data ?? []) as unknown as BookingRow[], error: error?.message ?? null };
}

export type SessionRow = {
  id: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  status: string;
  coach_id: string;
  location_id: string;
  coaches: { display_name: string } | null;
  locations: (Named & { timezone: string }) | null;
  programmes: Named;
  bookings: {
    id: string;
    status: BookingStatus;
    student_id: string;
    method: string;
    student_note: string | null;
    is_late_cancellation: boolean;
    students: { first_name: string; last_name: string; is_junior: boolean } | null;
  }[];
};

export async function listSessions(filter: { from: string; to: string; coachId?: string; locationId?: string }) {
  const supabase = await createClient();
  let q = supabase
    .from("lesson_sessions")
    .select(
      "id, starts_at, ends_at, capacity, status, coach_id, location_id, coaches(display_name), locations(name, timezone), programmes(name), bookings(id, status, student_id, method, student_note, is_late_cancellation, students(first_name, last_name, is_junior))",
    )
    .gte("starts_at", filter.from)
    .lt("starts_at", filter.to)
    .neq("status", "cancelled");
  if (filter.coachId) q = q.eq("coach_id", filter.coachId);
  if (filter.locationId) q = q.eq("location_id", filter.locationId);
  const { data, error } = await q.order("starts_at").limit(1000);
  return { rows: (data ?? []) as unknown as SessionRow[], error: error?.message ?? null };
}

/** Locations, programmes (with where they are offered) and coaches (with where they teach) that can be booked. */
export async function bookingCatalogue() {
  const supabase = await createClient();
  const [locations, programmes, coaches] = await Promise.all([
    supabase.from("locations").select("id, name, city, timezone").eq("is_active", true).order("name"),
    supabase
      .from("programmes")
      .select("id, name, category, audience, description, default_duration_minutes, max_participants, base_price_myr, programme_locations(location_id, price_myr, is_active)")
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    supabase
      .from("coaches")
      .select("id, display_name, title, auto_booking_enabled, coach_locations(location_id)")
      .eq("is_active", true)
      .order("display_name"),
  ]);
  type P = {
    id: string; name: string; category: string; audience: string; description: string | null; default_duration_minutes: number;
    max_participants: number; base_price_myr: number | null; programme_locations: { location_id: string; price_myr: number | null; is_active: boolean }[];
  };
  type C = { id: string; display_name: string; title: string | null; auto_booking_enabled: boolean; coach_locations: { location_id: string }[] };
  return {
    locations: (locations.data ?? []) as { id: string; name: string; city: string; timezone: string }[],
    programmes: ((programmes.data ?? []) as unknown as P[]).map((p) => ({
      ...p,
      programme_locations: p.programme_locations.filter((pl) => pl.is_active),
    })),
    coaches: (coaches.data ?? []) as unknown as C[],
    error: locations.error?.message ?? programmes.error?.message ?? coaches.error?.message ?? null,
  };
}

/** Students the signed-in student or guardian may book for. */
export async function bookableStudents(portal: "student" | "parent", ids: { student_id: string | null; parent_id: string | null }) {
  const supabase = await createClient();
  if (portal === "student") {
    if (!ids.student_id) return [];
    const { data } = await supabase.from("students").select("id, first_name, last_name, is_junior, status").eq("id", ids.student_id);
    return (data ?? []).filter((s) => s.status === "active");
  }
  const { data } = await supabase
    .from("parent_students")
    .select("can_book, students(id, first_name, last_name, is_junior, status)")
    .eq("parent_id", ids.parent_id ?? "");
  type S = { id: string; first_name: string; last_name: string; is_junior: boolean; status: string };
  return ((data ?? []) as unknown as { can_book: boolean; students: S | null }[])
    .filter((l) => l.can_book && l.students?.status === "active")
    .map((l) => l.students!);
}

export async function bookingSettings() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("system_settings")
    .select("key, value")
    .in("key", ["booking.cancel_window_hours", "booking.reschedule_window_hours", "booking.min_lead_hours", "booking.max_advance_days", "booking.late_cancel_fee_percent"]);
  const get = (k: string, d: number) => {
    const v = data?.find((r) => r.key === k)?.value;
    return typeof v === "number" ? v : d;
  };
  return {
    cancelHours: get("booking.cancel_window_hours", 24),
    rescheduleHours: get("booking.reschedule_window_hours", 24),
    leadHours: get("booking.min_lead_hours", 12),
    advanceDays: get("booking.max_advance_days", 60),
    lateFeePercent: get("booking.late_cancel_fee_percent", 50),
  };
}

/**
 * The first free start time (ISO) for this coach, location and lesson between two
 * dates (inclusive, "YYYY-MM-DD"), or null when there is none. Uses the same
 * database rules as the time picker, in 31-day steps.
 */
export async function firstFreeSlot(coachId: string, locationId: string, programmeId: string, fromYmd: string, toYmd: string) {
  const supabase = await createClient();
  for (let from = fromYmd; from <= toYmd; from = addDays(from, 31)) {
    const end = addDays(from, 30);
    const { data, error } = await supabase.rpc("get_available_slots", {
      p_coach_id: coachId,
      p_location_id: locationId,
      p_programme_id: programmeId,
      p_from: from,
      p_to: end < toYmd ? end : toYmd,
    });
    if (error) return null;
    const first = (data as { starts_at: string }[] | null)?.[0]?.starts_at;
    if (first) return first;
  }
  return null;
}
