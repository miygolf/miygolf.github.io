import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { Alert } from "@/components/ui/alert";
import { getSessionProfile } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage() {
  const profile = await getSessionProfile();
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mb-6 mt-1.5 text-sm text-muted-foreground">Pick something you have not used before.</p>
      {profile ? (
        <ResetPasswordForm />
      ) : (
        <Alert variant="error">
          This reset link has expired. <Link href="/forgot-password" className="font-semibold underline">Request a new one</Link>.
        </Alert>
      )}
    </>
  );
}
