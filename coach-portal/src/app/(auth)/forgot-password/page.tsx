import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mb-6 mt-1.5 text-sm text-muted-foreground">Enter your email and we will send you a link to choose a new password.</p>
      <ForgotPasswordForm />
      <p className="mt-8 text-center text-sm"><Link href="/login" className="font-semibold text-primary hover:underline">Back to sign in</Link></p>
    </>
  );
}
