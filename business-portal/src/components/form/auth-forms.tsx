"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { login, requestReset, setPassword, setupBusiness } from "@/lib/auth/actions";
import type { Result } from "@/lib/result";
import { useHydrated } from "@/lib/use-hydrated";

type F = { name: string; label: string; type?: string; auto?: string; hint?: string };
function Form({ fields, button, run, children }: { fields: F[]; button: string; run: (v: Record<string, string>) => Promise<Result | void>; children?: React.ReactNode }) {
  const ready = useHydrated();
  const [pending, start] = useTransition();
  const [r, setR] = useState<Result | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const errs = r && !r.ok ? r.fieldErrors ?? {} : {};
  if (r?.ok) return <Alert variant="success">{r.message}</Alert>;
  return (
    <form method="post" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); start(async () => { try { setR((await run(v)) ?? null); } catch (x) { if (x && typeof x === "object" && "digest" in x) throw x; setR({ ok: false, error: "No connection. Try again." }); } }); }}>
      {r && !r.ok && <Alert variant="error">{r.error}</Alert>}
      {fields.map((f) => {
        const p = { id: f.name, autoComplete: f.auto ?? "off", value: v[f.name] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV((o) => ({ ...o, [f.name]: e.target.value })), "aria-invalid": errs[f.name] ? true : undefined };
        return <Field key={f.name} id={f.name} label={f.label} error={errs[f.name]} hint={f.hint}>{f.type === "password" ? <PasswordInput {...p} /> : <Input {...p} type={f.type ?? "text"} autoCapitalize={f.type === "email" ? "none" : undefined} />}</Field>;
      })}
      {children}
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={!ready}>{button}</Button>
    </form>
  );
}
const pw = "At least 10 characters with a letter and a number.";
export const LoginForm = ({ next }: { next?: string }) => <Form fields={[{ name: "email", label: "Email", type: "email", auto: "username" }, { name: "password", label: "Password", type: "password", auto: "current-password" }]} button="Sign in" run={(v) => login({ email: v.email ?? "", password: v.password ?? "" }, next)}><p className="text-right"><Link href="/forgot-password" className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline">Forgot password?</Link></p></Form>;
export const ForgotForm = () => <Form fields={[{ name: "email", label: "Email", type: "email", auto: "email" }]} button="Send reset link" run={(v) => requestReset({ email: v.email ?? "" })} />;
export const PasswordForm = () => <Form fields={[{ name: "password", label: "New password", type: "password", auto: "new-password", hint: pw }, { name: "confirm", label: "Type it again", type: "password", auto: "new-password" }]} button="Save password" run={(v) => setPassword({ password: v.password ?? "", confirm: v.confirm ?? "" })} />;
export const SetupForm = () => <Form button="Create the business" run={(v) => setupBusiness({ code: v.code ?? "", legal_name: v.legal_name ?? "", trade_name: v.trade_name ?? "", registration_number: v.registration_number ?? "", full_name: v.full_name ?? "", email: v.email ?? "", password: v.password ?? "" })}
  fields={[{ name: "code", label: "Set-up code", type: "password", hint: "The SETUP_CODE saved on the server." }, { name: "legal_name", label: "Registered business name (as on the SSM certificate)" }, { name: "trade_name", label: "Trading name (optional)" }, { name: "registration_number", label: "SSM registration number (optional)" }, { name: "full_name", label: "Your name", auto: "name" }, { name: "email", label: "Your email", type: "email", auto: "email" }, { name: "password", label: "Password", type: "password", auto: "new-password", hint: pw }]} />;
