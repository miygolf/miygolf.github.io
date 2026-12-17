import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "@/components/auth/register-form";

export const metadata: Metadata = { title: "Request access" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Request access</h1>
      <p className="mb-6 mt-1.5 text-sm text-muted-foreground">Create your account. Coach Iqbal approves every new student.</p>
      <RegisterForm />
      <p className="mt-8 text-center text-sm text-muted-foreground">
        Already approved? <Link href="/login" className="font-semibold text-primary hover:underline">Sign in</Link>
      </p>
    </>
  );
}
