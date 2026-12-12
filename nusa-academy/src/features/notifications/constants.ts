export const AUDIENCES = [
  { key: "everyone", label: "Everyone", short: "Everyone" },
  { key: "students", label: "Students (with their own login)", short: "Students" },
  { key: "parents", label: "Parents / guardians", short: "Parents" },
  { key: "coaches", label: "Coaches", short: "Coaches" },
  { key: "staff", label: "Academy staff (admins and managers)", short: "Staff" },
] as const;
export const AUDIENCE_KEYS = AUDIENCES.map((a) => a.key) as [string, ...string[]];
export const audienceLabel = (k: string) => AUDIENCES.find((a) => a.key === k)?.short ?? k;

export const TYPE_LABEL: Record<string, string> = {
  booking_requested: "Booking request",
  booking_confirmed: "Booking confirmed",
  booking_rejected: "Booking declined",
  booking_cancelled: "Booking cancelled",
  lesson_reminder: "Lesson reminder",
  package_expiring: "Package expiring",
  credits_low: "Credits low",
  payment_verified: "Payment received",
  payment_rejected: "Payment problem",
  coaching_feedback: "Coaching",
  drill_assigned: "Practice",
  system: "Academy news",
};
