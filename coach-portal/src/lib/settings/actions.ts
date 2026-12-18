"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fieldErrorsFrom, type ActionResult } from "@/lib/auth/schemas";
import { requireCoach } from "@/lib/auth/session";
import { zonedToUtc, addDays } from "@/lib/datetime";
import { createClient } from "@/lib/supabase/server";
import {
  availabilityRuleSchema, bookingRulesSchema, exceptionSchema, lessonTypeSchema, locationSchema,
  type AvailabilityRuleInput, type BookingRulesInput, type ExceptionInput, type LessonTypeInput, type LocationInput,
} from "./schemas";

const FAIL: ActionResult = { ok: false, error: "Something went wrong. Please try again." };
const invalid = (e: z.ZodError): ActionResult => ({ ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(e) });
const log = (where: string, e: { code?: string } | null) => console.error(`[settings] ${where} failed`, { code: e?.code });
const done = (message: string): ActionResult => { revalidatePath("/coach/settings"); revalidatePath("/coach/calendar"); revalidatePath("/app/bookings/new"); return { ok: true, message }; };
const id = z.uuid();

export async function saveBookingRules(input: BookingRulesInput): Promise<ActionResult> {
  await requireCoach();
  const p = bookingRulesSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const { error } = await supabase.from("coach_settings").update({
    display_name: p.data.displayName, contact_phone: p.data.contactPhone, default_duration_minutes: p.data.defaultDurationMinutes,
    buffer_minutes: p.data.bufferMinutes, min_advance_hours: p.data.minAdvanceHours, cancellation_notice_hours: p.data.cancellationNoticeHours,
    default_booking_mode: p.data.defaultBookingMode,
  }).eq("singleton", true);
  if (error) { log("rules", error); return FAIL; }
  return done("Booking rules saved. They apply to new bookings; existing lessons keep their own buffer.");
}

// ------------------------------------------------------------ locations
export async function saveLocation(locationId: string | null, input: LocationInput): Promise<ActionResult> {
  await requireCoach();
  const p = locationSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const row = { name: p.data.name, address: p.data.address, notes: p.data.notes };
  const { error } = locationId && id.safeParse(locationId).success
    ? await supabase.from("locations").update(row).eq("id", locationId)
    : await supabase.from("locations").insert(row);
  if (error) {
    if (error.code === "23505") return { ok: false, error: "A location with that name already exists.", fieldErrors: { name: "Already in use" } };
    log("location", error); return FAIL;
  }
  return done("Location saved.");
}

export async function setLocationActive(locationId: string, active: boolean): Promise<ActionResult> {
  await requireCoach();
  if (!id.safeParse(locationId).success) return FAIL;
  const supabase = await createClient();
  const { error } = await supabase.from("locations").update({ active }).eq("id", locationId);
  if (error) { log("location-active", error); return FAIL; }
  return done(active ? "Location is bookable again." : "Location hidden from new bookings. Existing lessons are unaffected.");
}

// ------------------------------------------------------------ lesson types
export async function saveLessonType(lessonTypeId: string | null, input: LessonTypeInput): Promise<ActionResult> {
  await requireCoach();
  const p = lessonTypeSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const row = { name: p.data.name, description: p.data.description, duration_minutes: p.data.durationMinutes, price_sen: p.data.price };
  const { error } = lessonTypeId && id.safeParse(lessonTypeId).success
    ? await supabase.from("lesson_types").update(row).eq("id", lessonTypeId)
    : await supabase.from("lesson_types").insert(row);
  if (error) {
    if (error.code === "23505") return { ok: false, error: "A lesson type with that name already exists.", fieldErrors: { name: "Already in use" } };
    log("lesson-type", error); return FAIL;
  }
  return done("Lesson type saved.");
}

export async function setLessonTypeActive(lessonTypeId: string, active: boolean): Promise<ActionResult> {
  await requireCoach();
  if (!id.safeParse(lessonTypeId).success) return FAIL;
  const supabase = await createClient();
  const { error } = await supabase.from("lesson_types").update({ active }).eq("id", lessonTypeId);
  if (error) { log("lesson-type-active", error); return FAIL; }
  return done(active ? "Lesson type is bookable again." : "Lesson type hidden from new bookings.");
}

// ------------------------------------------------------------ weekly availability
export async function addAvailability(input: AvailabilityRuleInput): Promise<ActionResult> {
  await requireCoach();
  const p = availabilityRuleSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const rows = [...new Set(p.data.weekdays)].map((weekday) => ({
    location_id: p.data.locationId, weekday, start_time: p.data.startTime, end_time: p.data.endTime, booking_mode: p.data.bookingMode,
  }));
  const { error } = await supabase.from("availability_rules").insert(rows);
  if (error) { log("availability-add", error); return FAIL; }
  return done(rows.length === 1 ? "Availability added." : `${rows.length} days added.`);
}

export async function removeAvailability(ruleId: string): Promise<ActionResult> {
  await requireCoach();
  if (!id.safeParse(ruleId).success) return FAIL;
  const supabase = await createClient();
  const { error } = await supabase.from("availability_rules").delete().eq("id", ruleId);
  if (error) { log("availability-remove", error); return FAIL; }
  return done("Availability removed. Lessons already booked are not affected.");
}

// ------------------------------------------------------------ one-off exceptions
export async function addException(input: ExceptionInput): Promise<ActionResult> {
  await requireCoach();
  const p = exceptionSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const supabase = await createClient();
  const { data: s } = await supabase.from("coach_settings").select("timezone").maybeSingle();
  const tz = (s as { timezone?: string } | null)?.timezone ?? "Asia/Kuala_Lumpur";
  const d = p.data;
  const starts = zonedToUtc(d.startDate, d.allDay ? "00:00" : d.startTime, tz);
  const ends = d.allDay ? zonedToUtc(addDays(d.endDate, 1), "00:00", tz) : zonedToUtc(d.endDate, d.endTime, tz);
  if (!(ends > starts)) return { ok: false, error: "The end must be after the start.", fieldErrors: { endDate: "Check the dates" } };
  const { error } = await supabase.from("availability_exceptions").insert({
    kind: d.kind, location_id: d.locationId, starts_at: starts.toISOString(), ends_at: ends.toISOString(), booking_mode: d.bookingMode, reason: d.reason,
  });
  if (error) { log("exception-add", error); return FAIL; }
  return done(d.kind === "blocked" ? "Time blocked." : "Extra time added.");
}

export async function removeException(exceptionId: string): Promise<ActionResult> {
  await requireCoach();
  if (!id.safeParse(exceptionId).success) return FAIL;
  const supabase = await createClient();
  const { error } = await supabase.from("availability_exceptions").delete().eq("id", exceptionId);
  if (error) { log("exception-remove", error); return FAIL; }
  return done("Removed.");
}
