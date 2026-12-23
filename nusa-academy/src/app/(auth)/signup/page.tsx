import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { academyName } from "@/lib/academy";
import { DEMO_MODE } from "@/lib/demo";
import { bookingPath } from "@/lib/auth/signup-next";
import { SignupForm } from "./signup-form";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string; as?: string }> }) {
  const sp = await searchParams;
  const next = bookingPath(sp.next);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Start your {BRAND.journey}</h1>
      <p className="mt-1 text-sm text-slate">Create a student account, or a parent account to manage junior golfers.</p>
      {DEMO_MODE && (
        <Alert tone="warning" className="mt-6">
          Creating accounts is off in the demo.{" "}
          <Link href="/login" className="font-medium underline underline-offset-2">Sign in with a demo account</Link> instead.
        </Alert>
      )}
      <SignupForm academy={await academyName()} next={next} parent={sp.as === "parent"} />
      <p className="mt-8 text-center text-sm text-slate">
        Already have an account?{" "}
        <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"} className="font-medium text-ink underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </>
  );
}
