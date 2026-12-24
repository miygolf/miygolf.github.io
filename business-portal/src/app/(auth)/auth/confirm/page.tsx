import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { confirmLink } from "@/lib/auth/actions";
export const metadata: Metadata = { title: "Continue", referrer: "no-referrer" };
export default async function Confirm({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string }> }) {
  const { token_hash, type } = await searchParams;
  return (
    <>
      <h1 className="text-xl font-semibold">{type === "invite" ? "You are invited" : type === "recovery" ? "Reset your password" : "Continue"}</h1>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{type === "invite" || type === "recovery" ? "Tap continue to choose your password." : "Tap continue to confirm."}</p>
      {token_hash && type ? <form action={confirmLink}><input type="hidden" name="token_hash" value={token_hash} /><input type="hidden" name="type" value={type} /><Button size="lg" className="w-full">Continue</Button></form> : <p className="text-sm text-destructive">This link is incomplete. Open the full link again.</p>}
    </>
  );
}
