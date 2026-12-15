import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { confirmEmailLink } from "./actions";
import { BRAND } from "@/lib/brand";

const COPY: Record<string, { title: string; text: string; button: string }> = {
  invite: { title: `Welcome to ${BRAND.short}`, text: "Tap Continue, then choose your password.", button: "Continue" },
  recovery: { title: "Reset your password", text: "Tap Continue, then choose a new password.", button: "Continue" },
  signup: { title: "Confirm your email", text: "Tap Continue to finish setting up your account.", button: "Continue" },
};

/** Landing page for email links ({{ .SiteURL }}/auth/confirm?token_hash=…&type=…). */
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string; next?: string }>;
}) {
  const { token_hash, type, next } = await searchParams;
  if (!token_hash || !type) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">This link is not complete</h1>
        <p className="mt-2 text-sm text-slate">Open the link from the email again, or ask for a new one.</p>
        <p className="mt-8 text-sm">
          <Link href="/forgot-password" className="underline underline-offset-4">Send me a new link</Link>
        </p>
      </>
    );
  }
  const copy = COPY[type] ?? { title: `Continue to ${BRAND.short}`, text: "Tap Continue to sign in.", button: "Continue" };
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
      <p className="mt-1 text-sm text-slate">{copy.text}</p>
      <form action={confirmEmailLink} className="mt-8">
        <input type="hidden" name="token_hash" value={token_hash} />
        <input type="hidden" name="type" value={type} />
        {next && <input type="hidden" name="next" value={next} />}
        <SubmitButton className="w-full" size="lg" pendingText="Please wait…" data-testid="confirm-link">
          {copy.button}
        </SubmitButton>
      </form>
    </>
  );
}
