"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Select } from "@/components/ui/select";
import { createClientAccount } from "@/lib/clients/actions";
import { createClientSchema, EXPERIENCE_LEVELS, LEVEL_LABEL, type CreateClientInput } from "@/lib/clients/schemas";
import { cn } from "@/lib/utils";

export function CreateClientForm() {
  const hydrated = useHydrated();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<CreateClientInput, unknown, unknown>({
    resolver: zodResolver(createClientSchema),
    defaultValues: { fullName: "", email: "", phone: "", experienceLevel: "", method: "invite", password: "" },
  });
  const { errors } = form.formState;
  const method = useWatch({ control: form.control, name: "method" });

  const submit = form.handleSubmit(() => {
    setError(null);
    start(async () => {
      const r = await createClientAccount(form.getValues());
      if (r.ok && r.data) {
        toast.success(r.message);
        router.push(`/coach/clients/${r.data.id}`);
      } else if (!r.ok) {
        setError(r.error);
        for (const [k, msg] of Object.entries(r.fieldErrors ?? {})) form.setError(k as keyof CreateClientInput, { message: msg });
      }
    });
  });

  return (
    <form method="post" onSubmit={submit} className="space-y-4" noValidate>
      {error && <Alert variant="error">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="fullName" label="Full name" error={errors.fullName?.message}>
          <Input id="fullName" aria-invalid={!!errors.fullName} {...form.register("fullName")} />
        </Field>
        <Field id="email" label="Email" error={errors.email?.message}>
          <Input id="email" type="email" inputMode="email" autoCapitalize="none" aria-invalid={!!errors.email} {...form.register("email")} />
        </Field>
        <Field id="phone" label="Phone (optional)" error={errors.phone?.message}>
          <Input id="phone" type="tel" inputMode="tel" aria-invalid={!!errors.phone} {...form.register("phone")} />
        </Field>
        <Field id="experienceLevel" label="Experience level">
          <Select id="experienceLevel" {...form.register("experienceLevel")}>
            <option value="">Not set</option>
            {EXPERIENCE_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </Select>
        </Field>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">How will they sign in?</legend>
        {([
          ["invite", "Email an invitation", "They get a link to choose their own password."],
          ["password", "Set a password now", "Give it to them in person; they can change it later."],
        ] as const).map(([value, title, desc]) => (
          <label key={value} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3", method === value && "border-primary bg-secondary/50")}>
            <input type="radio" value={value} className="mt-1 size-4 accent-[var(--primary)]" {...form.register("method")} />
            <span><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-muted-foreground">{desc}</span></span>
          </label>
        ))}
      </fieldset>

      {method === "password" && (
        <Field id="password" label="Temporary password" hint="At least 8 characters, with a letter and a number." error={errors.password?.message}>
          <PasswordInput id="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
        </Field>
      )}
      <p className="text-xs text-muted-foreground">Accounts you create are approved straight away.</p>
      <Button type="submit" loading={pending} disabled={!hydrated}>Create client</Button>
    </form>
  );
}
