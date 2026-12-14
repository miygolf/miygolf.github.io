"use client";
import { FormMessage } from "@/components/ui/alert";
import { Field, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { publishTermsAction } from "./actions";

export function TermsEditor({ body, next }: { body: string; next: number }) {
  const { state, run, val } = useFormAction(publishTermsAction, { body });
  return (
    <form action={run} className="space-y-4">
      <FormMessage state={state} />
      <Field
        label="Terms text"
        htmlFor="terms_body"
        hint='"## " starts a heading, "- " a bullet point. Words in braces are filled in from the settings.'
      >
        <Textarea id="terms_body" name="body" rows={18} maxLength={30000} required defaultValue={val("body")} className="font-mono" />
      </Field>
      <div className="flex justify-end">
        <SubmitButton pendingText="Publishing…">Publish as version {next}</SubmitButton>
      </div>
    </form>
  );
}
