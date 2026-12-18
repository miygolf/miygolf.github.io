"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { recordPayment } from "@/lib/packages/actions";
import { METHOD_LABEL } from "@/lib/packages/schemas";
import { PAYMENT_METHODS } from "@/lib/domain";
import { useAction } from "@/lib/use-action";

export function PaymentForm({ clients, defaults }: { clients: { id: string; name: string }[]; defaults: { clientId?: string; clientPackageId?: string; bookingId?: string; amount?: string } }) {
  const { ready, pending, error, fieldErrors, run } = useAction();
  const [formKey, setFormKey] = useState(0);
  return (
    <form
      key={formKey}
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (n: string) => String(f.get(n) ?? "");
        run(() => recordPayment({
          clientId: g("clientId"), amount: g("amount"), received: g("received") || "0", method: g("method") as (typeof PAYMENT_METHODS)[number],
          paidAt: g("paidAt"), reference: g("reference"), notes: g("notes"), clientPackageId: defaults.clientPackageId, bookingId: defaults.bookingId,
        }), () => setFormKey((k) => k + 1));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="pay-client" label="Client" error={fieldErrors.clientId}>
          <Select id="pay-client" name="clientId" defaultValue={defaults.clientId ?? ""}><option value="">Choose a client…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </Field>
        <Field id="pay-method" label="Method" error={fieldErrors.method}>
          <Select id="pay-method" name="method" defaultValue="bank_transfer">{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select>
        </Field>
        <Field id="pay-amount" label="Amount due (RM)" error={fieldErrors.amount}><Input id="pay-amount" name="amount" inputMode="decimal" defaultValue={defaults.amount} /></Field>
        <Field id="pay-received" label="Received so far (RM)" error={fieldErrors.received} hint="Leave empty (0) if nothing has been received yet."><Input id="pay-received" name="received" inputMode="decimal" defaultValue="" /></Field>
        <Field id="pay-date" label="Date received (optional)" error={fieldErrors.paidAt}><Input id="pay-date" name="paidAt" type="date" /></Field>
        <Field id="pay-ref" label="Reference (optional)" error={fieldErrors.reference} hint="For example a transfer reference."><Input id="pay-ref" name="reference" maxLength={120} /></Field>
      </div>
      <Field id="pay-notes" label="Notes (optional)" error={fieldErrors.notes}><Textarea id="pay-notes" name="notes" rows={2} maxLength={1000} /></Field>
      {(defaults.clientPackageId || defaults.bookingId) && <p className="text-xs text-muted-foreground">This payment will be linked to the {defaults.clientPackageId ? "package" : "booking"} you came from.</p>}
      {error && !Object.keys(fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">You enter these amounts by hand. The portal does not process payments or check them against a bank.</p>
      <Button type="submit" size="sm" loading={pending} disabled={!ready}>Record payment</Button>
    </form>
  );
}
