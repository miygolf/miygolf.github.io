export type BookingStatus = "requested" | "confirmed" | "rejected" | "cancelled" | "completed" | "no_show";
type Tone = "neutral" | "success" | "warning" | "danger" | "info";

export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: Tone }> = {
  requested: { label: "Waiting for approval", tone: "warning" },
  confirmed: { label: "Confirmed", tone: "success" },
  rejected: { label: "Declined", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  completed: { label: "Completed", tone: "info" },
  no_show: { label: "No-show", tone: "danger" },
};

export const METHOD_LABEL: Record<string, string> = {
  automatic: "Booked online",
  manual_request: "Request",
  staff_created: "Booked by staff",
};

export const AUDIENCE_LABEL: Record<string, string> = { all: "All ages", junior: "Juniors", adult: "Adults" };
