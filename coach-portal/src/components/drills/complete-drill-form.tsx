"use client";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { completeDrill } from "@/lib/drills/actions";
import { useAction } from "@/lib/use-action";

export function CompleteDrillForm({ id }: { id: string }) {
  const { ready, pending, error, fieldErrors, run } = useAction();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => completeDrill({ id, feedback: String(new FormData(e.currentTarget).get("feedback") ?? "") }));
      }}
    >
      <Field id="cd-feedback" label="How did it go? (optional)" hint="Your coach sees this." error={fieldErrors.feedback}>
        <Textarea id="cd-feedback" name="feedback" rows={3} maxLength={1000} placeholder="e.g. Hit 16 of 20, struggled with the left side" />
      </Field>
      {error && !Object.keys(fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <Button type="submit" loading={pending} disabled={!ready}><Check aria-hidden /> Mark as done</Button>
    </form>
  );
}
