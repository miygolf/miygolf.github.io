import type { Metadata } from "next";
import Link from "next/link";
import { DEMO_MODE } from "@/lib/demo";
import { DemoAccounts } from "./demo-accounts";
import { LoginForm } from "./login-form";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{DEMO_MODE ? "Try the academy app" : "Welcome back"}</h1>
      <p className="mt-1 text-sm text-slate">
        {DEMO_MODE ? "Sign in as any role and look around. Nothing you do reaches a real person." : `Sign in to continue your ${BRAND.journey}.`}
      </p>
      {DEMO_MODE && <DemoAccounts next={next ?? "/"} />}
      <LoginForm next={next ?? "/"} linkError={error} />
      {!DEMO_MODE && <p className="mt-8 text-center text-sm text-slate">
        New to {BRAND.short}?{" "}
        <Link href={next?.startsWith("/book") ? `/signup?next=${encodeURIComponent(next)}` : "/signup"} className="font-medium text-ink underline underline-offset-4">
          Create an account
        </Link>
      </p>}
    </>
  );
}
