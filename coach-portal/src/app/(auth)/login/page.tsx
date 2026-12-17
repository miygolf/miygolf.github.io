import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mb-6 mt-1.5 text-sm text-muted-foreground">Sign in to your coaching portal.</p>
      {error === "link" && (
        <Alert variant="error" className="mb-5">
          That link has expired or was already used. Request a new one from “Forgot password”.
        </Alert>
      )}
      <LoginForm next={next} />
      <p className="mt-8 text-center text-sm text-muted-foreground">
        New student? <Link href="/register" className="font-semibold text-primary hover:underline">Request access</Link>
      </p>
    </>
  );
}
