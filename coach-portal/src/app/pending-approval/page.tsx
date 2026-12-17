import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Clock, ShieldAlert, XCircle } from "lucide-react";
import { BrandLockup } from "@/components/brand-logo";
import { SignOutButton } from "@/components/shell/sign-out-button";
import { homePathFor, STATUS_COPY } from "@/lib/auth/routing";
import { requireSignedIn } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Account status" };

const ICONS = { pending: Clock, rejected: XCircle, suspended: ShieldAlert } as const;

export default async function PendingApprovalPage() {
  const me = await requireSignedIn();
  if (me.status === "active") redirect(homePathFor(me));
  const copy = STATUS_COPY[me.status];
  const Icon = ICONS[me.status];
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 py-8">
      <BrandLockup />
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <span className="mb-5 flex size-14 items-center justify-center rounded-full bg-secondary text-primary"><Icon className="size-7" aria-hidden /></span>
        <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
        <p className="mt-3 text-muted-foreground">{copy.body}</p>
        <p className="mt-4 text-sm text-muted-foreground">Signed in as {me.email}</p>
        <div className="mt-8"><SignOutButton variant="outline" /></div>
      </div>
    </main>
  );
}
