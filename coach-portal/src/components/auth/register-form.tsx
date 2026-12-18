"use client";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { register } from "@/lib/auth/actions";
import { registerSchema, type RegisterInput } from "@/lib/auth/schemas";

export function RegisterForm() {
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: "", email: "", phone: "", password: "", confirmPassword: "" },
  });
  const { errors } = form.formState;
  const err = (k: keyof RegisterInput) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-error` : undefined });

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    start(async () => {
      const result = await register(values);
      if (!result) return;
      if (result.ok) return setDone(result.message ?? "Registration received.");
      setError(result.error);
      for (const [k, msg] of Object.entries(result.fieldErrors ?? {})) form.setError(k as keyof RegisterInput, { message: msg });
    });
  });

  if (done) {
    return (
      <div className="space-y-4">
        <Alert variant="success">
          <p className="font-semibold">Registration received</p>
          <p className="mt-1">{done}</p>
        </Alert>
      </div>
    );
  }

  return (
    <form method="post" onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && <Alert variant="error">{error}</Alert>}
      <Field id="fullName" label="Full name" error={errors.fullName?.message}>
        <Input id="fullName" autoComplete="name" {...err("fullName")} {...form.register("fullName")} />
      </Field>
      <Field id="email" label="Email" error={errors.email?.message}>
        <Input id="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" {...err("email")} {...form.register("email")} />
      </Field>
      <Field id="phone" label="Phone (optional)" hint="Used by your coach to reach you about lessons." error={errors.phone?.message}>
        <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+60 12-345 6789" {...err("phone")} {...form.register("phone")} />
      </Field>
      <Field id="password" label="Password" hint="At least 8 characters, with a letter and a number." error={errors.password?.message}>
        <PasswordInput id="password" autoComplete="new-password" {...err("password")} {...form.register("password")} />
      </Field>
      <Field id="confirmPassword" label="Confirm password" error={errors.confirmPassword?.message}>
        <PasswordInput id="confirmPassword" autoComplete="new-password" {...err("confirmPassword")} {...form.register("confirmPassword")} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={!hydrated}>Request access</Button>
      <p className="text-center text-xs text-muted-foreground">New accounts are reviewed and approved by your coach before you can sign in.</p>
    </form>
  );
}
