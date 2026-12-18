"use client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { saveBookingRules } from "@/lib/settings/actions";
import { useAction } from "@/lib/use-action";

export interface RulesView {
  displayName: string; contactPhone: string; defaultDurationMinutes: number; bufferMinutes: number;
  minAdvanceHours: number; cancellationNoticeHours: number; defaultBookingMode: "instant" | "approval";
}

export function BookingRulesForm({ rules }: { rules: RulesView }) {
  const { ready, pending, error, fieldErrors, run } = useAction();
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (k: string) => String(f.get(k) ?? "");
        run(() => saveBookingRules({
          displayName: g("displayName"), contactPhone: g("contactPhone"), defaultDurationMinutes: g("defaultDurationMinutes"),
          bufferMinutes: g("bufferMinutes"), minAdvanceHours: g("minAdvanceHours"), cancellationNoticeHours: g("cancellationNoticeHours"),
          defaultBookingMode: g("defaultBookingMode") as "instant" | "approval",
        }));
      }}
    >
      {error && fieldErrors && Object.keys(fieldErrors).length > 0 && <Alert variant="error" className="sm:col-span-2">{error}</Alert>}
      <Field id="displayName" label="Name shown to clients" error={fieldErrors.displayName}><Input id="displayName" name="displayName" defaultValue={rules.displayName} /></Field>
      <Field id="contactPhone" label="Contact phone" error={fieldErrors.contactPhone}><Input id="contactPhone" name="contactPhone" inputMode="tel" defaultValue={rules.contactPhone} /></Field>
      <Field id="defaultDurationMinutes" label="Default lesson length (minutes)" error={fieldErrors.defaultDurationMinutes} hint="Each lesson type has its own length; this is the fallback.">
        <Input id="defaultDurationMinutes" name="defaultDurationMinutes" inputMode="numeric" defaultValue={rules.defaultDurationMinutes} />
      </Field>
      <Field id="bufferMinutes" label="Buffer after each lesson (minutes)" error={fieldErrors.bufferMinutes} hint="Nobody can book the time right after a lesson.">
        <Input id="bufferMinutes" name="bufferMinutes" inputMode="numeric" defaultValue={rules.bufferMinutes} />
      </Field>
      <Field id="minAdvanceHours" label="Minimum notice to book (hours)" error={fieldErrors.minAdvanceHours} hint="Clients cannot book sooner than this.">
        <Input id="minAdvanceHours" name="minAdvanceHours" inputMode="numeric" defaultValue={rules.minAdvanceHours} />
      </Field>
      <Field id="cancellationNoticeHours" label="Free cancellation notice (hours)" error={fieldErrors.cancellationNoticeHours} hint="Shown to clients; you decide per cancellation whether to forfeit a credit.">
        <Input id="cancellationNoticeHours" name="cancellationNoticeHours" inputMode="numeric" defaultValue={rules.cancellationNoticeHours} />
      </Field>
      <Field id="defaultBookingMode" label="Default for new availability" error={fieldErrors.defaultBookingMode}>
        <Select id="defaultBookingMode" name="defaultBookingMode" defaultValue={rules.defaultBookingMode}>
          <option value="approval">Needs my approval</option>
          <option value="instant">Instant booking</option>
        </Select>
      </Field>
      <div className="sm:col-span-2"><Button type="submit" loading={pending} disabled={!ready}>Save rules</Button></div>
    </form>
  );
}
