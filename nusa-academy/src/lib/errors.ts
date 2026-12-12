/** Turns Supabase/Postgres errors into messages people can act on. */
const HINTS: Record<string, string> = {
  COACH_NOT_AT_LOCATION: "This coach does not work at the selected location.",
  FACILITY_INVALID: "That facility is not available at this location.",
  LOCATION_FULL: "The location is fully booked at that time. Please choose another time.",
  SESSION_FULL: "This lesson is already full.",
  SESSION_CLOSED: "This lesson is no longer open for booking.",
  JUNIOR_NEEDS_GUARDIAN: "Golfers under 18 must be registered by a parent or guardian.",
  CONSENT_REQUIRED: "Guardian consent is required.",
  INVALID_DOB: "Please enter a valid date of birth.",
  LAST_SUPER_ADMIN: "The academy must keep at least one Super Admin.",
  SELF_STATUS: "You cannot change your own account status.",
  IMMUTABLE_ROLE: "Super Admin always has every permission.",
  REFUND_EXCEEDS_PAYMENT: "The refund is larger than the amount paid.",
  NAME_REQUIRED: "A first name is required.",
  HOURS_OVERLAP: "Opening hours overlap on the same day. Please fix the times.",
  COACH_HAS_SESSIONS: "This coach has upcoming lessons at this location. Move or cancel them first.",
  LOCATION_HAS_SESSIONS: "This location has upcoming lessons. Move or cancel them first.",
  PARENT_NOT_FOUND: "No active parent account uses that email. Ask the parent to sign up as Parent / Guardian first.",
  STUDENT_NOT_FOUND: "Student not found.",
  COACH_INACTIVE: "This coach is not active.",
  SETTING_TYPE: "That value has the wrong type for this setting.",
  SETTING_RANGE: "That value is not allowed for this setting.",
  AVAILABILITY_OVERLAP: "Two availability blocks overlap (a coach cannot be in two places at once). Please fix the times.",
  TIME_OFF_HAS_LESSONS: "Lessons are already booked in that period. Move or cancel them first.",
  LOCATION_INACTIVE: "This location is not open for booking.",
  PROGRAMME_NOT_OFFERED: "This programme is not offered at that location.",
  IN_PAST: "That time has already passed.",
  TOO_SOON: "That is too soon — lessons must be booked further ahead.",
  TOO_FAR: "That is too far ahead to book yet.",
  OUTSIDE_HOURS: "The location is closed at that time.",
  LOCATION_CLOSED: "The location is closed on that day.",
  COACH_UNAVAILABLE: "The coach is not available at that time.",
  COACH_TIME_OFF: "The coach is away at that time.",
  SLOT_TAKEN: "Sorry — that time was just taken. Please choose another.",
  STUDENT_BUSY: "This student already has a lesson (or a request) at that time.",
  STUDENT_INACTIVE: "This student's profile is not active.",
  STUDENT_AUDIENCE: "This programme is not for this student's age group.",
  BOOKING_NOT_PENDING: "This request has already been answered.",
  REASON_REQUIRED: "Please give a short reason — the student will see it.",
  BOOKING_CLOSED: "This booking can no longer be changed.",
  RESCHEDULE_TOO_LATE: "It is too late to change this lesson online. Please contact the academy.",
  RESCHEDULE_PENDING: "A new time for this lesson is already waiting for approval.",
};

interface PgLikeError {
  code?: string;
  message?: string;
  hint?: string | null;
  details?: string | null;
}

export function friendlyError(error: unknown): string {
  const e = (error ?? {}) as PgLikeError;
  if (e.hint && HINTS[e.hint]) return HINTS[e.hint]!;
  switch (e.code) {
    case "23P01":
      return "That time overlaps with another booking. Please choose a different time.";
    case "23505":
      return "This record already exists.";
    case "23503":
      return "This record is linked to something that no longer exists.";
    case "23514":
      return "Some values are not valid. Please check the form.";
    case "42501":
      return e.message && !e.message.includes("row-level security")
        ? e.message
        : "You do not have permission to do this.";
    case "P0001":
      return e.message ?? "The request could not be completed.";
  }
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

export type ActionState = {
  ok: boolean;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
  /** Echo of submitted (non-secret) values so forms keep what people typed after an error. */
  values?: Record<string, string>;
} | null;

/** Collects non-secret form values to send back with an error. */
export function echo(formData: FormData, omit: string[] = ["password", "confirm"]): Record<string, string> {
  const out: Record<string, string> = {};
  formData.forEach((v, k) => {
    if (typeof v === "string" && !omit.includes(k) && !k.startsWith("$")) out[k] = v;
  });
  return out;
}

/** ActionState for a form that failed validation: first message + per-field messages + typed values. */
export function invalid(issues: { path: PropertyKey[]; message: string }[], formData: FormData): ActionState {
  const fieldErrors: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? "");
    if (k && !fieldErrors[k]) fieldErrors[k] = i.message;
  }
  return { ok: false, error: issues[0]?.message ?? "Please check the form.", fieldErrors, values: echo(formData) };
}

/** ActionState for a database/server refusal, keeping typed values. */
export function failed(error: unknown, formData?: FormData): ActionState {
  return { ok: false, error: friendlyError(error), values: formData ? echo(formData) : undefined };
}
