"use client";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/auth/schemas";
import { EXPERIENCE_LEVELS, LEVEL_LABEL, profileSchema, type ProfileInput, type ProfileOutput } from "@/lib/clients/schemas";

/** Shared by the coach (editing a client) and by clients (editing themselves). */
export function ProfileForm({ defaults, onSave, submitLabel = "Save changes" }: {
  defaults: ProfileInput;
  onSave: (values: ProfileInput) => Promise<ActionResult>;
  submitLabel?: string;
}) {
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<ProfileInput, unknown, ProfileOutput>({ resolver: zodResolver(profileSchema), defaultValues: defaults });
  const { errors, isDirty } = form.formState;
  const a11y = (k: keyof ProfileInput) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-error` : undefined });

  // The resolver validates in the browser; the raw input is sent and validated again on the server.
  const submit = form.handleSubmit(() => {
    const values = form.getValues();
    setError(null);
    start(async () => {
      const r = await onSave(values);
      if (r.ok) {
        toast.success(r.message ?? "Saved.");
        form.reset(values);
      } else {
        setError(r.error);
        for (const [k, msg] of Object.entries(r.fieldErrors ?? {})) form.setError(k as keyof ProfileInput, { message: msg });
      }
    });
  });

  return (
    <form method="post" onSubmit={submit} className="space-y-4" noValidate>
      {error && <Alert variant="error">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="fullName" label="Full name" error={errors.fullName?.message}>
          <Input id="fullName" autoComplete="name" {...a11y("fullName")} {...form.register("fullName")} />
        </Field>
        <Field id="phone" label="Phone" error={errors.phone?.message}>
          <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+60 12-345 6789" {...a11y("phone")} {...form.register("phone")} />
        </Field>
        <Field id="experienceLevel" label="Experience level" error={errors.experienceLevel?.message}>
          <Select id="experienceLevel" {...form.register("experienceLevel")}>
            <option value="">Not set</option>
            {EXPERIENCE_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </Select>
        </Field>
        <Field id="handicap" label="Handicap (optional)" hint="For example 18 or 12.4" error={errors.handicap?.message}>
          <Input id="handicap" inputMode="decimal" {...a11y("handicap")} {...form.register("handicap")} />
        </Field>
      </div>
      <Field id="goals" label="Coaching goals" error={errors.goals?.message}>
        <Textarea id="goals" rows={4} placeholder="What do you want to achieve?" {...a11y("goals")} {...form.register("goals")} />
      </Field>
      <Button type="submit" loading={pending} disabled={!hydrated || !isDirty}>{submitLabel}</Button>
    </form>
  );
}
