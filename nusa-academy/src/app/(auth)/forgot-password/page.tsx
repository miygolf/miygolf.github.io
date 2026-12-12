"use client";
import Link from "next/link";
import { useActionState } from "react";
import { FormMessage } from "@/components/ui/alert";
import { Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { requestPasswordReset } from "../actions";

export default function ForgotPasswordPage() {
  const [state, action] = useActionState(requestPasswordReset, null);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1 text-sm text-slate">We will email you a secure link.</p>
      <form action={action} className="mt-8 space-y-4" noValidate>
        <FormMessage state={state} />
        <Field label="Email" htmlFor="email">
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <SubmitButton className="w-full" size="lg" pendingText="Sending…">
          Send reset link
        </SubmitButton>
      </form>
      <p className="mt-8 text-center text-sm">
        <Link href="/login" className="text-slate underline underline-offset-4 hover:text-ink">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
