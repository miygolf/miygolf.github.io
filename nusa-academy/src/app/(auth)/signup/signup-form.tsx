"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage } from "@/components/ui/alert";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/utils";
import { signUp } from "../actions";

const TYPES = [
  { value: "student", title: "Student", text: "I am 18 or older and I play" },
  { value: "parent", title: "Parent / Guardian", text: "I manage junior golfers" },
] as const;

export function SignupForm({ academy, next, parent }: { academy: string; next?: string | null; parent?: boolean }) {
  const [state, action] = useActionState(signUp, null);
  const [type, setType] = useState<"student" | "parent">(parent ? "parent" : "student");
  const fe = state?.fieldErrors ?? {};
  const v = state?.values ?? {};

  if (state?.ok) {
    return (
      <div className="mt-8">
        <FormMessage state={state} />
        <p className="mt-4 text-sm text-slate">Open the link on this device to finish signing up.</p>
      </div>
    );
  }

  return (
    <form action={action} className="mt-8 space-y-4" noValidate>
      <FormMessage state={state} />
      {next && <input type="hidden" name="next" value={next} />}
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">I am a…</legend>
        <div className="grid grid-cols-2 gap-2">
          {TYPES.map((t) => (
            <label
              key={t.value}
              className={cn(
                "cursor-pointer rounded-xl border p-3 transition",
                type === t.value ? "border-ink bg-ink text-white" : "border-mist bg-white hover:border-silver",
              )}
            >
              <input type="radio" name="account_type" value={t.value} checked={type === t.value} onChange={() => setType(t.value)} className="sr-only" />
              <span className="block text-sm font-semibold">{t.title}</span>
              <span className={cn("block text-xs", type === t.value ? "text-silver" : "text-slate")}>{t.text}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Full name" htmlFor="full_name" error={fe.full_name}>
        <Input id="full_name" name="full_name" autoComplete="name" required aria-invalid={!!fe.full_name} defaultValue={v.full_name} />
      </Field>
      <Field label="Email" htmlFor="email" error={fe.email}>
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required aria-invalid={!!fe.email} defaultValue={v.email} />
      </Field>
      <Field label="Mobile number" htmlFor="phone" hint="Optional. Used for lesson reminders." error={fe.phone}>
        <Input id="phone" name="phone" type="tel" autoComplete="tel" placeholder="+60 12-345 6789" aria-invalid={!!fe.phone} defaultValue={v.phone} />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 8 characters." error={fe.password}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required aria-invalid={!!fe.password} />
      </Field>
      <div className="space-y-3 rounded-xl border border-mist bg-white p-4">
        {type === "student" && <Checkbox name="is_adult" defaultChecked={v.is_adult === "on"} label="I confirm I am 18 years old or older." />}
        {fe.is_adult && <p className="text-sm text-danger">{fe.is_adult}</p>}
        <Checkbox
          name="pdpa_consent"
          defaultChecked={v.pdpa_consent === "on"}
          label={
            <>
              I agree to {academy} processing my personal data as described in the{" "}
              <Link href="/privacy" target="_blank" className="underline underline-offset-2">
                privacy notice
              </Link>{" "}
              (PDPA 2010).
            </>
          }
        />
        {fe.pdpa_consent && <p className="text-sm text-danger">{fe.pdpa_consent}</p>}
        <Checkbox name="marketing_consent" defaultChecked={v.marketing_consent === "on"} label="Send me academy news and programme offers (optional)." />
      </div>
      <SubmitButton className="w-full" size="lg" pendingText="Creating account…">
        Create account
      </SubmitButton>
    </form>
  );
}
