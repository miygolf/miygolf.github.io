import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { confirmEmailLink } from "@/lib/auth/actions";

export const metadata: Metadata = { title: "Continue", robots: { index: false } };

const COPY: Record<string, { title: string; body: string; cta: string }> = {
  recovery: { title: "Reset your password", body: "Tap continue to choose a new password.", cta: "Continue" },
  invite: { title: "Set up your account", body: "Coach Iqbal has invited you. Tap continue to choose your password.", cta: "Continue" },
  signup: { title: "Confirm your email", body: "Tap continue to confirm your email address.", cta: "Confirm email" },
  email_change: { title: "Confirm your new email", body: "Tap continue to confirm the change.", cta: "Confirm" },
};

/**
 * The one-time token is only spent when the person taps the button, so e-mail
 * scanners that pre-open links cannot use it up.
 */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string; next?: string }> }) {
  const { token_hash, type, next } = await searchParams;
  const copy = COPY[type ?? ""] ?? { title: "Continue to your portal", body: "Tap continue to finish signing in.", cta: "Continue" };
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
      <p className="mb-6 mt-1.5 text-sm text-muted-foreground">{copy.body}</p>
      {token_hash && type ? (
        <form action={confirmEmailLink}>
          <input type="hidden" name="token_hash" value={token_hash} />
          <input type="hidden" name="type" value={type} />
          {next && <input type="hidden" name="next" value={next} />}
          <Button type="submit" size="lg" className="w-full">{copy.cta}</Button>
        </form>
      ) : (
        <p className="text-sm text-destructive">This link is incomplete. Please use the link from your email again.</p>
      )}
    </>
  );
}
