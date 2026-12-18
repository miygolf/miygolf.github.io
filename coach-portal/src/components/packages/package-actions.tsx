"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { adjustCredits, cancelPackage } from "@/lib/packages/actions";
import { useAction } from "@/lib/use-action";

export function PackageActions({ id, clientId, active, priceSen }: { id: string; clientId: string; active: boolean; priceSen: number }) {
  const adjust = useAction();
  const cancel = useAction();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      {active && (
        <>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button size="sm" variant="outline" disabled={!adjust.ready}>Adjust credits</Button></DialogTrigger>
            <DialogContent>
              <DialogTitle>Adjust credits</DialogTitle>
              <DialogDescription>Add or remove lessons, for example a goodwill lesson or a correction. It is written to the ledger with your reason, and cannot go below what is already booked or used.</DialogDescription>
              <form
                className="mt-4 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  adjust.run(() => adjustCredits({ clientPackageId: id, delta: String(f.get("delta")), reason: String(f.get("reason")) }), () => setOpen(false));
                }}
              >
                <Field id="adj-delta" label="Change (lessons)" hint="Use 1 to add one lesson, -1 to remove one." error={adjust.fieldErrors.delta}><Input id="adj-delta" name="delta" inputMode="numeric" /></Field>
                <Field id="adj-reason" label="Reason" error={adjust.fieldErrors.reason}><Input id="adj-reason" name="reason" maxLength={300} /></Field>
                {adjust.error && !Object.keys(adjust.fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{adjust.error}</p>}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <DialogClose asChild><Button type="button" variant="outline">Back</Button></DialogClose>
                  <Button type="submit" loading={adjust.pending} disabled={!adjust.ready}>Save adjustment</Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
          <ConfirmDialog
            trigger={<Button size="sm" variant="outline" disabled={cancel.pending || !cancel.ready}>Cancel package</Button>}
            title="Cancel this package?" description="Unused credits can no longer be booked. This is refused while lessons are booked with it: cancel or move those first. Any refund is recorded separately on the Payments page."
            confirmLabel="Cancel package" destructive pending={cancel.pending}
            onConfirm={() => cancel.run(() => cancelPackage({ clientPackageId: id }))}
          />
        </>
      )}
      <Button asChild size="sm" variant="ghost"><Link href={`/coach/payments?client=${clientId}&package=${id}${priceSen > 0 ? `&amount=${(Math.floor(priceSen / 100))}.${String(priceSen % 100).padStart(2, "0")}` : ""}#record`}>Record payment</Link></Button>
      {cancel.error && <p role="alert" className="w-full text-sm font-medium text-destructive">{cancel.error}</p>}
    </div>
  );
}
