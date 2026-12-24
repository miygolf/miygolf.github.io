import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/auth/actions";
export const metadata: Metadata = { title: "No access" };
export default async function NoAccess({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page } = await searchParams;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">{page ? "You do not have access to this page" : "You are signed in, but not in a team yet"}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{page ? "Your role does not include it. The business owner can change what you see." : "Ask the business owner to invite the email address you signed in with, or to switch your access back on."}</p>
      <div className="flex gap-2">{page && <Button asChild><Link href="/more">Back</Link></Button>}<form action={logout}><Button variant="outline">Sign out</Button></form></div>
    </main>
  );
}
