export const GROUPS: { prefix: string; title: string; note?: string }[] = [
  { prefix: "academy", title: "Academy" },
  { prefix: "privacy", title: "Privacy (PDPA)", note: "Change the version only when the privacy notice text changes." },
  { prefix: "booking", title: "Booking rules", note: "Applied to every online booking, reschedule and cancellation." },
  { prefix: "credits", title: "Lesson credits", note: "Applied with packages and attendance (Phase 4)." },
  { prefix: "packages", title: "Packages", note: "Applied with packages (Phase 4)." },
  { prefix: "videos", title: "Swing videos", note: "Applied with video upload (Phase 5)." },
  { prefix: "notifications", title: "Notifications", note: "Email, WhatsApp and phone notifications also need their server settings (see Messages → Delivery set-up)." },
  { prefix: "data", title: "Data retention", note: "Applied every evening by the clean-up job: archived students are anonymised after the retention period." },
];

/** Settings that must not be edited from the screen (they would break other data). */
export const LOCKED = new Set(["academy.currency", "academy.timezone"]);

export const UNITS: Record<string, string> = {
  "booking.min_lead_hours": "hours",
  "booking.max_advance_days": "days",
  "booking.slot_interval_minutes": "minutes",
  "booking.travel_buffer_minutes": "minutes",
  "booking.single_lessons_per_month": "lessons",
  "booking.pay_within_minutes": "minutes",
  "booking.cancel_window_hours": "hours",
  "booking.reschedule_window_hours": "hours",
  "booking.late_cancel_fee_percent": "%",
  "credits.low_threshold": "credits",
  "packages.expiry_warning_days": "days",
  "videos.max_upload_mb": "MB",
  "data.retention_months": "months",
  "notifications.reminder_hours": "hours",
  "privacy.video_removal_days": "days",
  "data.audit_retention_months": "months",
};

export const LIMITS: Record<string, [number, number]> = {
  "booking.min_lead_hours": [0, 168],
  "booking.max_advance_days": [1, 365],
  "booking.slot_interval_minutes": [5, 120],
  "booking.travel_buffer_minutes": [0, 240],
  "booking.single_lessons_per_month": [0, 31],
  "booking.pay_within_minutes": [0, 1440],
  "booking.cancel_window_hours": [0, 168],
  "booking.reschedule_window_hours": [0, 168],
  "booking.late_cancel_fee_percent": [0, 100],
  "credits.low_threshold": [0, 50],
  "packages.expiry_warning_days": [0, 90],
  "videos.max_upload_mb": [10, 500],
  "data.retention_months": [6, 120],
  "notifications.reminder_hours": [24, 72],
  "privacy.video_removal_days": [0, 365],
  "data.audit_retention_months": [12, 120],
};

/** Text settings that may be left empty (empty turns the feature off), with their longest length. */
export const OPTIONAL_TEXT: Record<string, { max: number; placeholder: string }> = {
  "videos.app_name": { max: 30, placeholder: "e.g. CoachNow" },
  "videos.app_url": { max: 300, placeholder: "https://…" },
};

/** The outside video app link: https only, no spaces or quotes (the database checks the same). */
export const VIDEO_APP_URL = /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:[0-9]{2,5})?(\/[^\s"<>\\]*)?$/;
