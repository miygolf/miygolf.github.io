"use client";
import { useTransition } from "react";
import { Ban, Check, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { setClientStatus } from "@/lib/auth/actions";
import type { AccountStatus } from "@/lib/auth/routing";

/** Only the moves the database allows for the current status are offered. */
export function StatusActions({ clientId, name, status }: { clientId: string; name: string; status: AccountStatus }) {
  const [pending, start] = useTransition();
  const run = (to: "active" | "rejected" | "suspended") =>
    new Promise<void>((resolve) =>
      start(async () => {
        const r = await setClientStatus({ clientId, status: to });
        if (r.ok) toast.success(r.message);
        else toast.error(r.error);
        resolve();
      }),
    );

  return (
    <div className="flex flex-wrap gap-2">
      {(status === "pending" || status === "rejected") && (
        <Button size="sm" loading={pending} onClick={() => run("active")}><Check aria-hidden /> Approve</Button>
      )}
      {status === "pending" && (
        <ConfirmDialog trigger={<Button size="sm" variant="outline" disabled={pending}><X aria-hidden /> Reject</Button>}
          title={`Reject ${name}?`} description="They will not be able to sign in. You can approve them later." confirmLabel="Reject" destructive pending={pending} onConfirm={() => run("rejected")} />
      )}
      {status === "active" && (
        <ConfirmDialog trigger={<Button size="sm" variant="outline" disabled={pending}><Ban aria-hidden /> Suspend</Button>}
          title={`Suspend ${name}?`} description="They lose access to the portal immediately. Their history is kept and you can reactivate them at any time." confirmLabel="Suspend" destructive pending={pending} onConfirm={() => run("suspended")} />
      )}
      {status === "suspended" && (
        <Button size="sm" loading={pending} onClick={() => run("active")}><RotateCcw aria-hidden /> Reactivate</Button>
      )}
    </div>
  );
}
