import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { LoginForm } from "@/components/form/auth-forms";
export const metadata: Metadata = { title: "Sign in" };
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; ready?: string }> }) {
  const { next, error, ready } = await searchParams;
  return <><h1 className="mb-5 text-xl font-semibold">Sign in</h1>{error === "link" && <Alert variant="error" className="mb-4">That link has expired or was already used. Ask for a new one.</Alert>}{ready && <Alert variant="success" className="mb-4">Your business is ready. Sign in with the login you just made.</Alert>}<LoginForm next={next} /></>;
}
