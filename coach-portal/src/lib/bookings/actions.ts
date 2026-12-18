"use server";

import { revalidatePath } from "next/cache";
import { allow } from "@/lib/auth/rate-limit";
import { fieldErrorsFrom, type ActionResult } from "@/lib/auth/schemas";
import { requireActiveClient, requireCoach, requireSignedIn } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { isDateString } from "@/lib/datetime";
import {
  bookSlotSchema, cancelSchema, changeRequestSchema, coachBookSchema, confirmSchema, outcomeSchema,
  reasonSchema, rescheduleSchema, slotQuerySchema, type BookSlotInput, type CoachBookInput,
} from "./schemas";
import { run } from "./rpc";

const BAD_INPUT: ActionResult<never> = { ok: false, error: "Something looks wrong with that request. Please refresh and try again." };

function refresh() {
  revalidatePath("/coach/bookings");
  revalidatePath("/coach/calendar");
  revalidatePath("/coach/dashboard");
  revalidatePath("/app/bookings");
  revalidatePath("/app/dashboard");
}

export interface Slot { startsAt: string; endsAt: string; mode: "instant" | "approval" }

/** Open slots for the booking screen (the database applies availability, buffers, blocks and the notice period). */
export async function loadSlots(input: { locationId: string; lessonTypeId: string; from: string; to: string }): Promise<ActionResult<Slot[]>> {
  const parsed = slotQuerySchema.safeParse(input);
  if (!parsed.success || !isDateString(parsed.data.from) || !isDateString(parsed.data.to)) return BAD_INPUT;
  const me = await requireSignedIn();
  if (!(await allow({ action: "slots", limit: 120, windowSeconds: 600, subject: me.id }))) return { ok: false, error: "Too many requests. Please wait a moment." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_available_slots", {
    p_location: parsed.data.locationId, p_lesson_type: parsed.data.lessonTypeId, p_from: parsed.data.from, p_to: parsed.data.to,
  });
  if (error) { console.error("[bookings] slots failed", { code: error.code }); return { ok: false, error: "Could not load available times." }; }
  const rows = (data ?? []) as { starts_at: string; ends_at: string; booking_mode: "instant" | "approval" }[];
  return { ok: true, data: rows.map((r) => ({ startsAt: r.starts_at, endsAt: r.ends_at, mode: r.booking_mode })) };
}

/** A client books (instantly) or requests (needs approval) one of the offered slots. */
export async function bookSlot(input: BookSlotInput): Promise<ActionResult<{ status: string }>> {
  const me = await requireActiveClient();
  const parsed = bookSlotSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check your choices.", fieldErrors: fieldErrorsFrom(parsed.error) };
  if (!(await allow({ action: "book", limit: 15, windowSeconds: 3600, subject: me.id }))) return { ok: false, error: "Too many booking attempts. Please try again later." };
  const supabase = await createClient();
  const r = await run<{ status: string }>("create", supabase.rpc("create_booking", {
    p_client: me.id, p_lesson_type: parsed.data.lessonTypeId, p_location: parsed.data.locationId, p_starts_at: parsed.data.startsAt,
    p_payment_mode: parsed.data.paymentMode, p_notes: parsed.data.notes,
  }), "");
  if (!r.ok) return r;
  refresh();
  const status = r.data?.status ?? "pending";
  return { ok: true, data: { status }, message: status === "confirmed" ? "Your lesson is confirmed." : "Request sent. Your coach will confirm it soon." };
}

/** The coach books a lesson for a client (confirmed at once, may sit outside published hours). */
export async function coachBook(input: CoachBookInput): Promise<ActionResult> {
  await requireCoach();
  const parsed = coachBookSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check your choices.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const supabase = await createClient();
  const r = await run("coach-create", supabase.rpc("create_booking", {
    p_client: parsed.data.clientId, p_lesson_type: parsed.data.lessonTypeId, p_location: parsed.data.locationId,
    p_starts_at: parsed.data.startsAt, p_payment_mode: parsed.data.paymentMode, p_notes: parsed.data.notes,
  }), "Lesson booked.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}

export async function confirmBooking(input: { bookingId: string; paymentMode?: "package" | "pay_per_lesson" }): Promise<ActionResult> {
  await requireCoach();
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return BAD_INPUT;
  const supabase = await createClient();
  const r = await run("confirm", supabase.rpc("confirm_booking", { p_booking: parsed.data.bookingId, p_payment_mode: parsed.data.paymentMode ?? null }), "Booking confirmed.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}

export async function rejectBooking(input: { bookingId: string; reason?: string }): Promise<ActionResult> {
  await requireCoach();
  const parsed = reasonSchema.safeParse(input);
  if (!parsed.success) return BAD_INPUT;
  const supabase = await createClient();
  const r = await run("reject", supabase.rpc("reject_booking", { p_booking: parsed.data.bookingId, p_reason: parsed.data.reason }), "Request declined.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}

/** Coach: cancel any open booking (optionally forfeiting the package credit). */
export async function coachCancelBooking(input: { bookingId: string; reason?: string; forfeitCredit?: boolean }): Promise<ActionResult> {
  await requireCoach();
  const parsed = cancelSchema.safeParse(input);
  if (!parsed.success) return BAD_INPUT;
  const supabase = await createClient();
  const r = await run("cancel", supabase.rpc("cancel_booking", { p_booking: parsed.data.bookingId, p_reason: parsed.data.reason, p_forfeit_credit: parsed.data.forfeitCredit }), "Booking cancelled.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}

/** Client: withdraw their own pending request. (Confirmed lessons go through requestChange.) */
export async function withdrawRequest(input: { bookingId: string }): Promise<ActionResult> {
  await requireActiveClient();
  const parsed = reasonSchema.safeParse(input);
  if (!parsed.success) return BAD_INPUT;
  const supabase = await createClient();
  const r = await run("withdraw", supabase.rpc("cancel_booking", { p_booking: parsed.data.bookingId, p_reason: null, p_forfeit_credit: false }), "Request withdrawn.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}

export async function requestChange(input: { bookingId: string; kind: "cancel" | "reschedule"; note?: string; requestedStart?: string }): Promise<ActionResult> {
  const me = await requireActiveClient();
  const parsed = changeRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check your request.", fieldErrors: fieldErrorsFrom(parsed.error) };
  if (!(await allow({ action: "change-request", limit: 10, windowSeconds: 3600, subject: me.id }))) return { ok: false, error: "Too many requests. Please try again later." };
  const supabase = await createClient();
  const r = await run("change", supabase.rpc("request_booking_change", {
    p_booking: parsed.data.bookingId, p_kind: parsed.data.kind, p_note: parsed.data.note, p_requested_start: parsed.data.requestedStart ?? null,
  }), "Request sent to your coach.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}

export async function declineChange(input: { bookingId: string; reason?: string }): Promise<ActionResult> {
  await requireCoach();
  const parsed = reasonSchema.safeParse(input);
  if (!parsed.success) return BAD_INPUT;
  const supabase = await createClient();
  const r = await run("decline-change", supabase.rpc("decline_booking_change", { p_booking: parsed.data.bookingId, p_note: parsed.data.reason }), "Request declined. The lesson stays as booked.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}

export async function rescheduleBooking(input: { bookingId: string; newStart: string }): Promise<ActionResult> {
  await requireCoach();
  const parsed = rescheduleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose a valid new time." };
  const supabase = await createClient();
  const r = await run("reschedule", supabase.rpc("reschedule_booking", { p_booking: parsed.data.bookingId, p_new_start: parsed.data.newStart }), "Lesson moved.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}

export async function markOutcome(input: { bookingId: string; outcome: "completed" | "no_show" }): Promise<ActionResult> {
  await requireCoach();
  const parsed = outcomeSchema.safeParse(input);
  if (!parsed.success) return BAD_INPUT;
  const supabase = await createClient();
  const r = await run("complete", supabase.rpc("complete_booking", { p_booking: parsed.data.bookingId, p_outcome: parsed.data.outcome }),
    parsed.data.outcome === "completed" ? "Lesson marked as completed." : "Marked as a no-show.");
  if (r.ok) refresh();
  return r.ok ? { ok: true, message: r.message } : r;
}
