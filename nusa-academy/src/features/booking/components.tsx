import Link from "next/link";
import { CalendarClock, MapPin, MessageSquareText, Repeat2, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { cn, formatDateTime, formatMYR } from "@/lib/utils";
import { approveBookingAction, cancelBookingAction, rejectBookingAction } from "./actions";
import { BOOKING_STATUS, type BookingStatus } from "./constants";
import { ReasonAction } from "./forms";
import type { BookingRow } from "./queries";
import { studentName } from "./queries";
import { dayLabel, timeRange, ymdOf } from "./time";

export function StatusBadge({ status, late }: { status: BookingStatus; late?: boolean }) {
  const s = BOOKING_STATUS[status];
  return (
    <Badge tone={s.tone}>
      {s.label}
      {late && status === "cancelled" ? " · late" : ""}
    </Badge>
  );
}

/** "Mon, 4 Jan · 09:00–10:00" in the location's time zone. */
export function when(b: { starts_at: string; ends_at: string; locations: { timezone: string } | null }) {
  const tz = b.locations?.timezone;
  return `${dayLabel(ymdOf(b.starts_at, tz))} · ${timeRange(b.starts_at, b.ends_at, tz)}`;
}

export function BookingSummary({ b, showStudent = true, showCoach = true }: { b: BookingRow; showStudent?: boolean; showCoach?: boolean }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-sm font-semibold tabular-nums">{when(b)}</p>
      <p className="mt-0.5 text-sm">
        {b.programmes?.name}
        {showStudent && <span className="text-slate"> · {studentName(b)}{b.students?.is_junior ? " (junior)" : ""}</span>}
      </p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate">
        {showCoach && (
          <span className="inline-flex items-center gap-1">
            <UserRound className="h-3 w-3" aria-hidden="true" /> {b.coaches?.display_name}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3 w-3" aria-hidden="true" /> {b.locations?.name}
        </span>
        <span>
          {b.package_purchase_id
            ? "Package credit"
            : b.status === "cancelled" && b.late_fee_percent
              ? Number(b.price_myr) > 0
                ? `Late cancellation fee ${formatMYR(b.price_myr)} (${b.late_fee_percent}%)`
                : "Late cancellation fee waived"
              : b.status === "cancelled"
                ? "Nothing to pay"
                : b.price_myr !== null
                  ? formatMYR(b.price_myr)
                  : "Price to confirm"}
        </span>
      </p>
      {b.rescheduled_from_id && (
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-info">
          <Repeat2 className="h-3 w-3" aria-hidden="true" /> Moved from an earlier time
        </p>
      )}
      {b.student_note && (
        <p className="mt-1.5 flex gap-1.5 text-xs text-slate">
          <MessageSquareText className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /> “{b.student_note}”
        </p>
      )}
      {b.status === "rejected" && b.rejection_reason && <p className="mt-1.5 text-xs text-danger">Reason: {b.rejection_reason}</p>}
      {b.status === "cancelled" && b.cancellation_reason && <p className="mt-1.5 text-xs text-slate">Reason: {b.cancellation_reason}</p>}
    </div>
  );
}

/** Pending requests with Approve / Decline. */
export function RequestList({ rows, canDecide, showCoach = true }: { rows: BookingRow[]; canDecide: boolean; showCoach?: boolean }) {
  return (
    <ul className="divide-y divide-mist">
      {rows.map((b) => (
        <li key={b.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start">
          <BookingSummary b={b} showCoach={showCoach} />
          <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
            <p className="text-xs text-slate">Asked {formatDateTime(b.created_at)}</p>
            {canDecide && (
              <div className="flex flex-wrap gap-2">
                <ConfirmAction
                  confirm={false}
                  trigger="Approve"
                  triggerVariant="primary"
                  action={approveBookingAction}
                  hidden={{ booking_id: b.id }}
                />
                <ReasonAction
                  trigger="Decline"
                  triggerVariant="ghost"
                  title="Decline this request?"
                  description={`${studentName(b)} · ${when(b)}. The student sees your reason.`}
                  required
                  placeholder="e.g. I am fully booked that morning — could you try Thursday?"
                  confirmLabel="Decline request"
                  confirmVariant="danger"
                  action={rejectBookingAction}
                  hidden={{ booking_id: b.id }}
                />
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Cancel button for staff and coaches (reason required, the student is told). */
export function StaffCancel({ b }: { b: { id: string } & Parameters<typeof when>[0] & { students: { first_name: string; last_name: string } | null } }) {
  return (
    <ReasonAction
      trigger="Cancel"
      triggerVariant="ghost"
      title="Cancel this lesson?"
      description={`${studentName(b)} · ${when(b)}. The student (and guardian) are told your reason. Academy cancellations never count as late.`}
      required
      placeholder="e.g. Coach unwell — we will call to rebook"
      confirmLabel="Cancel lesson"
      confirmVariant="danger"
      action={cancelBookingAction}
      hidden={{ booking_id: b.id }}
    />
  );
}

export function DayHeading({ ymd, count, today }: { ymd: string; count?: number; today?: string }) {
  return (
    <h3 className={cn("flex items-center gap-2 px-5 pt-4 pb-2 text-xs font-semibold tracking-wide text-slate uppercase")}>
      <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
      {dayLabel(ymd, { weekday: "long" })}
      {ymd === today && <Badge tone="dark">Today</Badge>}
      {count !== undefined && <span className="ml-auto font-normal normal-case">{count} lesson{count === 1 ? "" : "s"}</span>}
    </h3>
  );
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="font-medium text-ink underline underline-offset-2 hover:text-steel">
      {children}
    </Link>
  );
}
