"use client";
import { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BookingView } from "@/components/bookings/booking-card";
import { coachCancelBooking, confirmBooking, declineChange, markOutcome, rejectBooking, rescheduleBooking } from "@/lib/bookings/actions";
import { zonedToUtc } from "@/lib/datetime";
import { useAction } from "@/lib/use-action";

function ReasonDialog({ trigger, title, description, label, confirmLabel, extra, pending, ready, error, onSubmit }: {
  trigger: React.ReactNode; title: string; description: string; label: string; confirmLabel: string; extra?: React.ReactNode;
  pending: boolean; ready: boolean; error: string | null; onSubmit: (reason: string, close: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <div className="mt-4 space-y-3">
          <label htmlFor="reason" className="text-sm font-medium">{label}</label>
          <Textarea id="reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          {extra}
          {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DialogClose asChild><Button variant="outline">Back</Button></DialogClose>
          <Button variant="destructive" loading={pending} disabled={!ready} onClick={() => onSubmit(reason, () => { setOpen(false); setReason(""); })}>{confirmLabel}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CoachBookingActions({ b }: { b: BookingView }) {
  const act = useAction();
  const [forfeit, setForfeit] = useState(false);
  const [newTime, setNewTime] = useState("");
  const busy = act.pending || !act.ready;

  const cancelDialog = (
    <ReasonDialog
      trigger={<Button size="sm" variant="outline" disabled={busy}>Cancel lesson</Button>}
      title="Cancel this lesson?" description="The client is notified. A reserved package credit is returned unless you choose to keep it."
      label="Reason (shown to the client, optional)" confirmLabel="Cancel lesson" pending={act.pending} ready={act.ready} error={act.error}
      extra={b.paymentMode === "package" ? (
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={forfeit} onChange={(e) => setForfeit(e.target.checked)} /> Late cancellation: keep the credit (it is used up)</label>
      ) : undefined}
      onSubmit={(reason, close) => act.run(() => coachCancelBooking({ bookingId: b.id, reason, forfeitCredit: forfeit }), close)}
    />
  );

  if (b.changeRequest && (b.status === "confirmed" || b.status === "pending")) {
    return (
      <>
        {b.changeRequest === "cancel" ? (
          <ConfirmDialog trigger={<Button size="sm" disabled={busy}><Check aria-hidden /> Approve cancellation</Button>}
            title="Cancel this lesson?" description="The client asked to cancel. Their reserved credit (if any) is returned." confirmLabel="Cancel lesson" destructive pending={act.pending}
            onConfirm={() => act.run(() => coachCancelBooking({ bookingId: b.id, reason: "Cancelled at your request." }))} />
        ) : (
          <Button size="sm" disabled={busy || !b.changeRequestedStart} onClick={() => b.changeRequestedStart && act.run(() => rescheduleBooking({ bookingId: b.id, newStart: b.changeRequestedStart! }))}><Check aria-hidden /> Move to requested time</Button>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => act.run(() => declineChange({ bookingId: b.id }))}><X aria-hidden /> Keep as booked</Button>
        {act.error && <p role="alert" className="w-full text-sm font-medium text-destructive">{act.error}</p>}
      </>
    );
  }

  if (b.status === "pending") {
    return (
      <>
        <Button size="sm" loading={act.pending} disabled={!act.ready} onClick={() => act.run(() => confirmBooking({ bookingId: b.id }))}><Check aria-hidden /> Confirm</Button>
        <ReasonDialog
          trigger={<Button size="sm" variant="outline" disabled={busy}><X aria-hidden /> Decline</Button>}
          title="Decline this request?" description="The client is notified and can choose another time."
          label="Reason (shown to the client, optional)" confirmLabel="Decline" pending={act.pending} ready={act.ready} error={act.error}
          onSubmit={(reason, close) => act.run(() => rejectBooking({ bookingId: b.id, reason }), close)}
        />
        {act.error && <p role="alert" className="w-full text-sm font-medium text-destructive">{act.error}</p>}
      </>
    );
  }

  if (b.status === "confirmed") {
    return (
      <>
        {b.started && (
          <>
            <Button size="sm" loading={act.pending} disabled={!act.ready} onClick={() => act.run(() => markOutcome({ bookingId: b.id, outcome: "completed" }))}><Check aria-hidden /> Mark completed</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act.run(() => markOutcome({ bookingId: b.id, outcome: "no_show" }))}>No-show</Button>
          </>
        )}
        {!b.started && (
          <Dialog>
            <DialogTrigger asChild><Button size="sm" variant="outline" disabled={busy}>Reschedule</Button></DialogTrigger>
            <DialogContent>
              <DialogTitle>Move this lesson</DialogTitle>
              <DialogDescription>Choose the new time (Malaysia time). The client is notified. Overlaps are refused.</DialogDescription>
              <div className="mt-4 space-y-1.5">
                <label htmlFor="resched" className="text-sm font-medium">New date and time</label>
                <Input id="resched" type="datetime-local" step={900} value={newTime} onChange={(e) => setNewTime(e.target.value)} />
                {act.error && <p role="alert" className="text-sm font-medium text-destructive">{act.error}</p>}
              </div>
              <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <DialogClose asChild><Button variant="outline">Back</Button></DialogClose>
                <DialogClose asChild>
                  <Button disabled={!newTime} onClick={() => { const [d, t] = newTime.split("T"); if (d && t) act.run(() => rescheduleBooking({ bookingId: b.id, newStart: zonedToUtc(d, t).toISOString() })); }}>Move lesson</Button>
                </DialogClose>
              </div>
            </DialogContent>
          </Dialog>
        )}
        {!b.started && cancelDialog}
        {act.error && <p role="alert" className="w-full text-sm font-medium text-destructive">{act.error}</p>}
      </>
    );
  }
  return null;
}
