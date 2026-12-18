"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { refundPayment, settlePayment } from "@/lib/packages/actions";
import { useAction } from "@/lib/use-action";

export function PaymentActions({ id, status, outstandingLabel, hasReceived }: { id: string; status: string; outstandingLabel: string; hasReceived: boolean }) {
  const settle = useAction();
  const refund = useAction();
  const [open, setOpen] = useState(false);
  if (status === "refunded") return null;
  return (
    <>
      {status !== "paid" && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" variant="outline" disabled={!settle.ready}>Add amount received</Button></DialogTrigger>
          <DialogContent>
            <DialogTitle>Add amount received</DialogTitle>
            <DialogDescription>Still outstanding: {outstandingLabel}. You cannot record more than what is due.</DialogDescription>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                settle.run(() => settlePayment({ paymentId: id, additional: String(f.get("additional")), paidAt: String(f.get("paidAt") ?? "") }), () => setOpen(false));
              }}
            >
              <Field id={`add-${id}`} label="Amount received now (RM)" error={settle.fieldErrors.additional}><Input id={`add-${id}`} name="additional" inputMode="decimal" /></Field>
              <Field id={`date-${id}`} label="Date received (optional)" error={settle.fieldErrors.paidAt}><Input id={`date-${id}`} name="paidAt" type="date" /></Field>
              {settle.error && !Object.keys(settle.fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{settle.error}</p>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <DialogClose asChild><Button type="button" variant="outline">Back</Button></DialogClose>
                <Button type="submit" loading={settle.pending} disabled={!settle.ready}>Save</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {hasReceived && (
        <ConfirmDialog
          trigger={<Button size="sm" variant="ghost" disabled={refund.pending || !refund.ready}>Mark refunded</Button>}
          title="Mark this payment as refunded?" description="Use this once the money has been given back. It is final: a refunded payment cannot be changed again. Package credits are not changed automatically."
          confirmLabel="Mark refunded" destructive pending={refund.pending}
          onConfirm={() => refund.run(() => refundPayment({ paymentId: id }))}
        />
      )}
      {refund.error && <p role="alert" className="w-full text-sm font-medium text-destructive">{refund.error}</p>}
    </>
  );
}
