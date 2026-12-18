"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { SlotPicker } from "@/components/bookings/slot-picker";
import type { BookingView } from "@/components/bookings/booking-card";
import { requestChange, withdrawRequest, type Slot } from "@/lib/bookings/actions";
import { formatDateTime } from "@/lib/datetime";
import { useAction } from "@/lib/use-action";

export function ClientBookingActions({ b }: { b: BookingView }) {
  const act = useAction();
  const [open, setOpen] = useState<"cancel" | "reschedule" | null>(null);
  const [note, setNote] = useState("");
  const [slot, setSlot] = useState<Slot | null>(null);

  if (b.status === "pending") {
    return (
      <ConfirmDialog
        trigger={<Button size="sm" variant="outline" disabled={act.pending || !act.ready}>Withdraw request</Button>}
        title="Withdraw this request?" description="Your coach will be told. You can send a new request any time." confirmLabel="Withdraw" destructive pending={act.pending}
        onConfirm={() => new Promise<void>((resolve) => { act.run(() => withdrawRequest({ bookingId: b.id })); resolve(); })}
      />
    );
  }
  if (b.status !== "confirmed" || b.started) return null;
  if (b.changeRequest) return <p className="text-sm text-muted-foreground">Waiting for your coach to answer your request.</p>;

  const close = () => { setOpen(null); setNote(""); setSlot(null); };
  return (
    <>
      {(["reschedule", "cancel"] as const).map((kind) => (
        <Dialog key={kind} open={open === kind} onOpenChange={(o) => (o ? setOpen(kind) : close())}>
          <DialogTrigger asChild><Button size="sm" variant="outline" disabled={!act.ready}>{kind === "reschedule" ? "Ask to reschedule" : "Ask to cancel"}</Button></DialogTrigger>
          <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
            <DialogTitle>{kind === "reschedule" ? "Ask to reschedule" : "Ask to cancel"}</DialogTitle>
            <DialogDescription>
              {kind === "reschedule" ? "Pick the time you would like instead. Your coach decides, and your current lesson stays booked until then." : "Your coach will review this. The lesson stays booked until they confirm."}
            </DialogDescription>
            <div className="mt-4 space-y-4">
              {kind === "reschedule" && <SlotPicker locationId={b.locationId} lessonTypeId={b.lessonTypeId} value={slot?.startsAt ?? null} onChange={setSlot} />}
              <div className="space-y-1.5">
                <label htmlFor={`note-${kind}`} className="text-sm font-medium">Note (optional)</label>
                <Textarea id={`note-${kind}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              {slot && <p className="text-sm text-muted-foreground">Requested: {formatDateTime(slot.startsAt, { weekday: "long" })}</p>}
              {act.error && <p role="alert" className="text-sm font-medium text-destructive">{act.error}</p>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <DialogClose asChild><Button variant="outline">Back</Button></DialogClose>
                <Button loading={act.pending} disabled={kind === "reschedule" && !slot}
                  onClick={() => act.run(() => requestChange({ bookingId: b.id, kind, note, requestedStart: kind === "reschedule" ? slot?.startsAt : undefined }), close)}>
                  Send request
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      ))}
    </>
  );
}
