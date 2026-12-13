"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Alert, FormMessage } from "@/components/ui/alert";
import { Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { signIn } from "../actions";

export function LoginForm({ next, linkError }: { next: string; linkError?: string }) {
  const [state, action] = useActionState(signIn, null);
  return (
    <form action={action} className="mt-8 space-y-4" noValidate>
      {linkError && <Alert tone="danger">That link has expired or was already used. Use “Forgot password?” below to get a new one, or ask the academy to resend your invite.</Alert>}
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next} />
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={state?.values?.email} />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <div className="flex justify-end">
        <Link href="/forgot-password" className="text-sm text-slate underline-offset-4 hover:text-ink hover:underline">
          Forgot password?
        </Link>
      </div>
      <SubmitButton className="w-full" size="lg" pendingText="Signing in…">
        Sign in
      </SubmitButton>
    </form>
  );
}
