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
  AVAILABILITY_OVERLAP: "Two availability blocks overlap at the same location. Please fix the times.",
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
  SINGLE_LESSON_LIMIT: "You already have a single lesson this month. To book more lessons, please buy a package.",
  TRAVEL_BUFFER: "The coach is at another location just before or after that time (travel time). Please choose a time further apart.",
  COACH_BUSY: "The coach is busy at that time (their own calendar shows another appointment).",
  BUSY_CALENDAR_URL: "Paste the private iCal address from Google Calendar (\"Secret address in iCal format\"), Outlook or iCloud.",
  SLOT_TAKEN: "Sorry — that time was just taken. Please choose another.",
  STUDENT_BUSY: "This student already has a lesson (or a request) at that time.",
  STUDENT_INACTIVE: "This student's profile is not active.",
  STUDENT_AUDIENCE: "This programme is not for this student's age group.",
  BOOKING_NOT_PENDING: "This request has already been answered.",
  REASON_REQUIRED: "Please give a short reason — the student will see it.",
  BOOKING_CLOSED: "This booking can no longer be changed.",
  RESCHEDULE_TOO_LATE: "It is too late to change this lesson online. Please contact the academy.",
  RESCHEDULE_PENDING: "A new time for this lesson is already waiting for approval.",
  TERMS_REQUIRED: "Tick the box to accept the Terms & Conditions.",
  TERMS_CHANGED: "The Terms & Conditions have just been updated. Please read them again and tick the box.",
  TERMS_LENGTH: "The terms must be between 50 and 30,000 characters.",
  TERMS_UNCHANGED: "Nothing has changed since the current version.",
  FEE_HAS_PAYMENTS: "A payment is already recorded for this fee. Reject or refund it first.",
  PACKAGE_UNAVAILABLE: "This package is not on sale.",
  PURCHASE_PENDING: "This package is already waiting for payment — pay for that one, or cancel it first.",
  PURCHASE_NOT_PENDING: "Only an unpaid purchase can be cancelled.",
  PURCHASE_HAS_PAYMENTS: "A payment is already recorded for this purchase. Ask the academy to cancel it.",
  PURCHASE_CLOSED: "This package is closed (cancelled, refunded or not started).",
  PAYMENT_TARGET: "There is nothing to pay for here.",
  METHOD_UNAVAILABLE: "This payment method cannot be used here.",
  REFERENCE_REQUIRED: "Enter the transfer reference from your bank or DuitNow receipt.",
  RECEIPT_REQUIRED: "Upload a photo or PDF of the receipt.",
  RECEIPT_INVALID: "The receipt file is not valid. Please upload it again.",
  NOTHING_TO_PAY: "Nothing is left to pay.",
  PAYMENT_EXCEEDS_BALANCE: "The amount is more than what is left to pay (payments waiting for verification count too).",
  PAYMENT_DATE: "The payment date must be in the last 12 months and not in the future.",
  PAYMENT_NOT_PENDING: "This payment has already been checked.",
  PAYMENT_NOT_REFUNDABLE: "Only a verified payment can be refunded.",
  CREDITS_NEGATIVE: "Not enough credits left in this package.",
  LEDGER_BOOKING_CONFLICT: "This lesson has already been charged.",
  EXPIRY_NOT_LATER: "The new last day must be later than the current one (and in the future).",
  ATTENDANCE_CLOSED: "Attendance can only be taken for confirmed lessons.",
  ATTENDANCE_TOO_EARLY: "This lesson has not started yet.",
  ATTENDANCE_LOCKED: "The coach's pay for this lesson is already approved, so attendance can no longer change.",
  STATEMENT_LOCKED: "This statement is already approved.",
  STATEMENT_EMPTY: "There are no paid lessons on this statement.",
  STATEMENT_FUTURE: "That month has not started yet.",
  STATEMENT_NOT_APPROVED: "Approve the statement before marking it paid.",
  COACH_REQUIRED: "Choose which coach this record is for.",
  RECORD_BOOKING: "That lesson does not belong to this student (and coach).",
  NOTE_EXISTS: "This lesson already has notes — open them instead.",
  NOTE_DATE: "The date must be within the last year and not in the future.",
  NOTE_EMPTY: "Write some feedback (or add scores) before sharing.",
  NOTE_SHARED: "This has already been shared with the student, so it cannot be deleted.",
  SCORES_INVALID: "Scores must be whole numbers from 1 to 10 (at most 20 areas).",
  HANDICAP_RANGE: "Handicap must be between -10 and 54.",
  TITLE_REQUIRED: "Give it a title (at least 2 letters).",
  TARGET_DATE: "The target date is not valid.",
  MILESTONE_ACHIEVED: "This milestone is already reached, so it cannot be deleted.",
  URL_INVALID: "The video link must be a full https:// address.",
  DRILL_UNAVAILABLE: "This drill is not available (it may be retired).",
  DUE_DATE: "The due date must be today or later (within a year).",
  DRILL_ALREADY_ASSIGNED: "This drill is already assigned and still open for this student.",
  DRILL_CLOSED: "This drill is closed.",
  REVIEW_REQUIRED: "Write a short review first.",
  PRACTICE_DATE: "The practice date must be within the last 60 days.",
  PRACTICE_EMPTY: "Enter how many repetitions or minutes you practised.",
  CONSENT_DETAILS: "Say how consent was given (form, verbal or email) and by whom.",
  VIDEO_CONSENT_REQUIRED: "Video recording consent is needed before swing videos can be added.",
  VIDEO_TYPE: "Upload an MP4, MOV or WEBM video.",
  VIDEO_TOO_LARGE: "The video is larger than the academy allows. Trim it, or record a shorter clip.",
  VIDEO_DATE: "The recording date is not valid.",
  VIDEO_PENDING_LIMIT: "You have too many unfinished uploads. Wait a day, or finish one first.",
  VIDEO_NOT_UPLOADED: "The video file has not finished uploading.",
  MESSAGE_REQUIRED: "Write the message (up to 1,000 characters).",
  AUDIENCE_INVALID: "Choose who should get this announcement.",
  LINK_INVALID: "The link must be a page in this app, starting with / (for example /student/book).",
  LOCATION_INVALID: "That location no longer exists.",
  RETRY_STATE: "Only failed or skipped messages can be sent again.",
  REPORT_RANGE: "Choose a period of up to one year, with the end on or after the start.",
  PUSH_INVALID: "This phone could not turn on notifications. Please try again.",
  ALREADY_ANONYMISED: "This student's data was already erased.",
  ARCHIVE_FIRST: "Archive the student first.",
  HAS_UPCOMING: "Cancel the student's upcoming lessons first.",
  NOT_A_COACH: "Only an active coach can link a calendar.",
  NOT_FOUND: "Not found."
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
