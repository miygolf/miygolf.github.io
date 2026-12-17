// Values mirrored from the database enums (supabase/migrations). Keep in sync.
export const BOOKING_STATUSES = ["pending", "confirmed", "completed", "cancelled", "rejected", "no_show"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = ["pending", "paid", "partially_paid", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ["cash", "bank_transfer", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const BOOKING_MODES = ["instant", "approval"] as const;
export type BookingMode = (typeof BOOKING_MODES)[number];

/** Which booking statuses can move to which (the database enforces the same table). */
export const BOOKING_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  pending: ["confirmed", "rejected", "cancelled"],
  confirmed: ["completed", "no_show", "cancelled"],
  completed: [],
  cancelled: [],
  rejected: [],
  no_show: [],
};

export const canTransition = (from: BookingStatus, to: BookingStatus) => BOOKING_TRANSITIONS[from].includes(to);

/** Friendly text for the error codes our database functions raise (message starts with the code). */
export function friendlyDbError(message: string | undefined): string {
  const code = /^([a-z_]+):/.exec(message ?? "")?.[1];
  const map: Record<string, string> = {
    slot_unavailable: "That time is no longer available. Please pick another.",
    too_soon: "That time is too soon to book online. Please choose a later slot.",
    too_many_pending: "You have several open requests. Please wait for your coach to answer them first.",
    duplicate_booking: "You already have a booking at that time.",
    no_credit: "No package credit is available for this lesson.",
    package_expires: "The package expires before that time.",
    has_reservations: "Cancel or move the upcoming lessons using this package first.",
    invalid_amount: "Please check the amounts.",
    reason_required: "Please give a reason.",
    invalid_client: "Please choose an active client.",
  };
  return (code && map[code]) || "Something went wrong. Please try again.";
}
