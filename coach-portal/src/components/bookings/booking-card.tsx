import { CalendarClock, MapPin, MessageSquare, Package, Repeat } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import type { BookingStatus } from "@/lib/domain";

export interface BookingView {
  id: string;
  status: BookingStatus;
  startsAt: string;
  when: string;          // "Fri, 18 Dec 2026"
  time: string;          // "9:00 am – 10:00 am"
  lessonType: string;
  locationName: string;
  locationId: string;
  lessonTypeId: string;
  clientId: string;
  clientName: string;
  paymentMode: "package" | "pay_per_lesson";
  bookingMode: "instant" | "approval";
  clientNotes: string | null;
  decisionReason: string | null;
  changeRequest: "cancel" | "reschedule" | null;
  changeNote: string | null;
  changeRequestedLabel: string | null;
  changeRequestedStart: string | null;
  started: boolean;      // lesson start time has passed
}

/** Read-only summary of one booking. Role-specific buttons are passed as children. */
export function BookingCard({ b, showClient, children }: { b: BookingView; showClient?: boolean; children?: React.ReactNode }) {
  return (
    <article className="space-y-3 rounded-xl border bg-card p-4 shadow-xs sm:p-5" aria-label={`${b.lessonType} on ${b.when}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          {showClient && <p className="truncate font-semibold">{b.clientName}</p>}
          <p className={showClient ? "text-sm text-muted-foreground" : "font-semibold"}>{b.lessonType}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {b.changeRequest && <Badge variant="warning">{b.changeRequest === "cancel" ? "Cancellation requested" : "Reschedule requested"}</Badge>}
          <StatusBadge status={b.status} />
        </div>
      </div>
      <ul className="space-y-1 text-sm text-muted-foreground">
        <li className="flex items-center gap-2"><CalendarClock className="size-4 shrink-0" aria-hidden /><span className="text-foreground">{b.when}</span> · {b.time}</li>
        <li className="flex items-center gap-2"><MapPin className="size-4 shrink-0" aria-hidden />{b.locationName}</li>
        <li className="flex items-center gap-2"><Package className="size-4 shrink-0" aria-hidden />{b.paymentMode === "package" ? "Package credit" : "Pay per lesson"}{b.status === "pending" && <span>· needs approval</span>}</li>
        {b.clientNotes && <li className="flex items-start gap-2"><MessageSquare className="mt-0.5 size-4 shrink-0" aria-hidden /><span className="whitespace-pre-wrap">{b.clientNotes}</span></li>}
        {b.changeRequest && (
          <li className="flex items-start gap-2 text-foreground"><Repeat className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{b.changeRequest === "cancel" ? "Asked to cancel." : `Asked to move to ${b.changeRequestedLabel ?? "another time"}.`}{b.changeNote ? ` “${b.changeNote}”` : ""}</span>
          </li>
        )}
        {b.decisionReason && (b.status === "rejected" || b.status === "cancelled") && <li className="text-foreground">Reason: {b.decisionReason}</li>}
      </ul>
      {children && <div className="flex flex-wrap gap-2 border-t pt-3">{children}</div>}
    </article>
  );
}
