import type { Metadata } from "next";
import Link from "next/link";
import { academyName } from "@/lib/academy";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Start your NUSA Journey</h1>
      <p className="mt-1 text-sm text-slate">Create a student account, or a parent account to manage junior golfers.</p>
      <SignupForm academy={await academyName()} />
      <p className="mt-8 text-center text-sm text-slate">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-ink underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </>
  );
}
