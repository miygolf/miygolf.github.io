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
