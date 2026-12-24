import type { Metadata } from "next";
import Link from "next/link";
import { ForgotForm } from "@/components/form/auth-forms";
export const metadata: Metadata = { title: "Forgot password" };
export default function Forgot() {
  return <><h1 className="text-xl font-semibold">Reset your password</h1><p className="mb-5 mt-1 text-sm text-muted-foreground">We send a link to choose a new one.</p><ForgotForm /><p className="mt-5 text-center"><Link href="/login" className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline">Back to sign in</Link></p></>;
}
