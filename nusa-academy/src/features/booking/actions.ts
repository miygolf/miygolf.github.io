"use server";
import { formatMYR } from "@/lib/utils";
import { kickOutbox } from "@/lib/notify/outbox";
import { refreshBusyTimes } from "@/lib/calendar/busy-sync";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess, requirePermission } from "@/lib/auth/access";
import { echo, failed, type ActionState } from "@/lib/errors";
import { checked, safePath, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { WEEKDAYS } from "@/features/locations/constants";
import { isYmd, zonedIso } from "./time";

const refresh = () => {
  revalidatePath("/", "layout");
  kickOutbox();
};
const hm = z.string().regex(/^\d{2}:\d{2}$/);

/**
 * Just before a booking is made, approved or moved: read the coach's own
 * calendar again if it was not read in the last minute, so a time they have
 * just filled elsewhere is refused (COACH_BUSY).
 */
async function freshBusyTimes(coachId: string | null | undefined) {
  if (coachId) await refreshBusyTimes([coachId], { maxAgeMinutes: 1, timeoutMs: 5000 });
}
async function bookingCoach(supabase: Awaited<ReturnType<typeof createClient>>, id: string): Promise<string | null> {
  const { data } = await supabase.from("bookings").select("coach_id").eq("id", id).maybeSingle();
  return data?.coach_id ?? null;
}

/** Only same-site paths are accepted as a place to go back to. */
async function locationTz(supabase: Awaited<ReturnType<typeof createClient>>, id: string): Promise<string> {
  const { data } = await supabase.from("locations").select("timezone").eq("id", id).maybeSingle();
  return data?.timezone ?? "Asia/Kuala_Lumpur";
}

// -----------------------------------------------------------------------------
// Availability and time off (coach for themself, or staff with schedules.manage;
// the database decides).
// -----------------------------------------------------------------------------
export async function saveAvailabilityAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const coachId = z.guid().parse(fd.get("coach_id"));
    const locationId = z.guid().parse(fd.get("location_id"));
    const rows: { weekday: number; start: string; end: string }[] = [];
    for (const { day, label } of WEEKDAYS) {
      if (!checked(fd, `d${day}_open`)) continue;
      const before = rows.length;
      for (const n of [1, 2]) {
        const s = text(fd, `d${day}_s${n}`);
        const e = text(fd, `d${day}_e${n}`);
        if (!s && !e) continue;
        if (!s || !e || !hm.safeParse(s).success || !hm.safeParse(e).success) {
          return { ok: false, error: `${label}: enter both a start and an end time.`, values: echo(fd) };
        }
        if (e <= s) return { ok: false, error: `${label}: the end time must be after the start time.`, values: echo(fd) };
        rows.push({ weekday: day, start: s, end: e });
      }
      if (rows.length === before) return { ok: false, error: `${label} is ticked — add its times or untick it.`, values: echo(fd) };
    }
    const supabase = await createClient();
    const { error } = await supabase.rpc("set_coach_availability", { p_coach_id: coachId, p_location_id: locationId, p_rows: rows });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: rows.length ? "Availability saved." : "Availability cleared for this location." };
  } catch (e) {
    return failed(e, fd);
  }
}

const timeOffSchema = z
  .object({
    start_date: z.iso.date("Choose the first day"),
    start_time: hm,
    end_date: z.iso.date("Choose the last day"),
    end_time: hm,
    reason: z.string().max(200).nullable(),
  })
  .refine((v) => `${v.end_date}T${v.end_time}` > `${v.start_date}T${v.start_time}`, {
    message: "Time off must end after it starts",
    path: ["end_date"],
  });

export async function addTimeOffAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const coachId = z.guid().parse(fd.get("coach_id"));
    const parsed = timeOffSchema.safeParse({
      start_date: text(fd, "start_date"),
      start_time: text(fd, "start_time") ?? "00:00",
      end_date: text(fd, "end_date") ?? text(fd, "start_date"),
      end_time: text(fd, "end_time") ?? "23:59",
      reason: text(fd, "reason"),
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the dates.", values: echo(fd) };
    const v = parsed.data;
    const supabase = await createClient();
    const { error } = await supabase.from("coach_time_off").insert({
      coach_id: coachId,
      starts_at: zonedIso(v.start_date, v.start_time),
      ends_at: zonedIso(v.end_date, v.end_time),
      reason: v.reason,
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Time off added. Students cannot book you then." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function removeTimeOffAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const id = z.guid().parse(fd.get("id"));
    const supabase = await createClient();
    const { data, error } = await supabase.from("coach_time_off").delete().eq("id", id).select("id");
    if (error) return failed(error);
    if (!data?.length) return { ok: false, error: "You cannot remove this time off." };
    refresh();
    return { ok: true, message: "Time off removed." };
  } catch (e) {
    return failed(e);
  }
}

// -----------------------------------------------------------------------------
// Booking (student, guardian, or staff on their behalf).
// -----------------------------------------------------------------------------
export async function bookSlotAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const done = safePath(fd.get("done"), "/");
  let status: string;
  let payBooking: string | null = null;
  try {
    await requireAccess();
    const startsAt = z.iso.datetime({ offset: true }).parse(fd.get("starts_at"));
    const note = text(fd, "note");
    if (note && note.length > 1000) return { ok: false, error: "The note is too long (1000 characters at most).", values: echo(fd) };
    const supabase = await createClient();
    const rescheduleId = text(fd, "reschedule_id");
    await freshBusyTimes(rescheduleId ? await bookingCoach(supabase, z.guid().parse(rescheduleId)) : z.guid().parse(fd.get("coach_id")));
    const { data, error } = rescheduleId
      ? await supabase.rpc("reschedule_booking", { p_booking_id: z.guid().parse(rescheduleId), p_starts_at: startsAt })
      : await supabase.rpc("book_lesson", {
          p_student_id: z.guid().parse(fd.get("student_id")),
          p_coach_id: z.guid().parse(fd.get("coach_id")),
          p_location_id: z.guid().parse(fd.get("location_id")),
          p_programme_id: z.guid().parse(fd.get("programme_id")),
          p_starts_at: startsAt,
          p_note: note,
          p_terms_version_id: fd.get("terms_version_id") ? z.guid().parse(fd.get("terms_version_id")) : null,
        });
    if (error) return failed(error, fd);
    const res = data as { status?: string; booking_id?: string; pay_now?: boolean } | null;
    status = res?.status ?? "requested";
    if (res?.pay_now && res.booking_id) payBooking = res.booking_id;
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  if (payBooking) redirect(`/${done.startsWith("/parent") ? "parent" : "student"}/packages/pay?booking=${payBooking}&hold=1`);
  redirect(`${done}${done.includes("?") ? "&" : "?"}booked=${status === "confirmed" ? "confirmed" : "requested"}`);
}

export async function cancelBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const id = z.guid().parse(fd.get("booking_id"));
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("cancel_booking", { p_booking_id: id, p_reason: text(fd, "reason") });
    if (error) return failed(error, fd);
    refresh();
    const late = Boolean((data as { late?: boolean } | null)?.late);
    if (!late) return { ok: true, message: "Booking cancelled." };
    const { data: b } = await supabase.from("bookings").select("price_myr, late_fee_percent").eq("id", id).maybeSingle();
    return {
      ok: true,
      message:
        b?.late_fee_percent && Number(b.price_myr) > 0
          ? `Cancelled. This was a late cancellation: a fee of ${formatMYR(b.price_myr)} (${b.late_fee_percent}% of the lesson price) is due under Packages & payments.`
          : "Cancelled. This was inside the cancellation window, so it counts as a late cancellation.",
    };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function approveBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const id = z.guid().parse(fd.get("booking_id"));
    const supabase = await createClient();
    await freshBusyTimes(await bookingCoach(supabase, id));
    const { error } = await supabase.rpc("approve_booking", { p_booking_id: id });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Approved — the student has been told." };
  } catch (e) {
    return failed(e);
  }
}

export async function rejectBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requireAccess();
    const id = z.guid().parse(fd.get("booking_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("reject_booking", { p_booking_id: id, p_reason: text(fd, "reason") ?? "" });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Declined — the student has been told why." };
  } catch (e) {
    return failed(e, fd);
  }
}

// -----------------------------------------------------------------------------
// Staff booking (bookings.manage): confirmed straight away.
// -----------------------------------------------------------------------------
export async function staffBookAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const done = safePath(fd.get("done"), "/admin/schedule");
  let date: string;
  try {
    await requirePermission("bookings.manage");
    const fields = z
      .object({
        student_id: z.guid("Choose a student"),
        location_id: z.guid("Choose a location"),
        programme_id: z.guid("Choose a programme"),
        coach_id: z.guid("Choose a coach"),
        date: z.string().refine(isYmd, "Choose the date"),
        time: hm.or(z.literal("")).refine((v) => v !== "", "Choose the start time"),
        minutes: z.coerce.number().int().min(15, "At least 15 minutes").max(480, "At most 8 hours").nullable(),
        note: z.string().max(1000).nullable(),
      })
      .safeParse({
        student_id: text(fd, "student_id") ?? "",
        location_id: text(fd, "location_id") ?? "",
        programme_id: text(fd, "programme_id") ?? "",
        coach_id: text(fd, "coach_id") ?? "",
        date: text(fd, "date") ?? "",
        time: text(fd, "time") ?? "",
        minutes: text(fd, "minutes"),
        note: text(fd, "note"),
      });
    if (!fields.success) {
      const fieldErrors: Record<string, string> = {};
      for (const i of fields.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
      return { ok: false, error: fields.error.issues[0]?.message, fieldErrors, values: echo(fd) };
    }
    const v = fields.data;
    const supabase = await createClient();
    const tz = await locationTz(supabase, v.location_id);
    await freshBusyTimes(v.coach_id);
    const { error } = await supabase.rpc("staff_book", {
      p_student_id: v.student_id,
      p_coach_id: v.coach_id,
      p_location_id: v.location_id,
      p_programme_id: v.programme_id,
      p_starts_at: zonedIso(v.date, v.time, tz),
      p_minutes: v.minutes,
      p_note: v.note,
    });
    if (error) return failed(error, fd);
    date = v.date;
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  redirect(`${done}?date=${date}&booked=confirmed`);
}

/** Staff move a booking to a new date/time (confirmed at once). */
export async function staffRescheduleAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("bookings.manage");
    const id = z.guid().parse(fd.get("booking_id"));
    const date = text(fd, "date");
    const time = text(fd, "time");
    if (!isYmd(date) || !time || !hm.safeParse(time).success) return { ok: false, error: "Choose the new date and time.", values: echo(fd) };
    const supabase = await createClient();
    const { data: b } = await supabase.from("bookings").select("location_id, coach_id").eq("id", id).maybeSingle();
    if (!b) return { ok: false, error: "Booking not found." };
    const tz = await locationTz(supabase, b.location_id);
    await freshBusyTimes(b.coach_id);
    const { error } = await supabase.rpc("reschedule_booking", { p_booking_id: id, p_starts_at: zonedIso(date, time, tz) });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Lesson moved — the coach and student have been told." };
  } catch (e) {
    return failed(e, fd);
  }
}
