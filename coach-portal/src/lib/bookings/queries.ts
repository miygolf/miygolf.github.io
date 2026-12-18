import "server-only";
import type { BookingView } from "@/components/bookings/booking-card";
import { formatDateTime, formatTime } from "@/lib/datetime";
import type { BookingStatus } from "@/lib/domain";

export const BOOKING_SELECT =
  "id, status, starts_at, ends_at, location_id, lesson_type_id, client_id, payment_mode, booking_mode, client_notes, decision_reason, change_request, change_request_note, change_requested_start, " +
  "client:profiles!bookings_client_id_fkey(full_name), lesson_types(name), locations(name)";

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export interface BookingRow {
  id: string; status: BookingStatus; starts_at: string; ends_at: string; location_id: string; lesson_type_id: string; client_id: string;
  payment_mode: "package" | "pay_per_lesson"; booking_mode: "instant" | "approval"; client_notes: string | null; decision_reason: string | null;
  change_request: "cancel" | "reschedule" | null; change_request_note: string | null; change_requested_start: string | null;
  client: { full_name: string } | { full_name: string }[] | null; lesson_types: { name: string } | { name: string }[] | null; locations: { name: string } | { name: string }[] | null;
}

export function toView(r: BookingRow, now = new Date()): BookingView {
  return {
    id: r.id, status: r.status, startsAt: r.starts_at,
    when: formatDateTime(r.starts_at, { weekday: "short", hour: undefined, minute: undefined }),
    time: `${formatTime(r.starts_at)} – ${formatTime(r.ends_at)}`,
    lessonType: one(r.lesson_types)?.name ?? "Lesson", locationName: one(r.locations)?.name ?? "—",
    locationId: r.location_id, lessonTypeId: r.lesson_type_id, clientId: r.client_id, clientName: one(r.client)?.full_name ?? "Client",
    paymentMode: r.payment_mode, bookingMode: r.booking_mode, clientNotes: r.client_notes, decisionReason: r.decision_reason,
    changeRequest: r.change_request, changeNote: r.change_request_note,
    changeRequestedStart: r.change_requested_start,
    changeRequestedLabel: r.change_requested_start ? formatDateTime(r.change_requested_start, { weekday: "short" }) : null,
    started: new Date(r.starts_at) <= now,
  };
}
