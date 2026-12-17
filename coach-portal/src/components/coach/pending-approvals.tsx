"use client";
import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { setClientStatus } from "@/lib/auth/actions";

export interface PendingClient {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  requestedAt: string; // already formatted in Asia/Kuala_Lumpur
}

export function PendingApprovals({ clients }: { clients: PendingClient[] }) {
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  function change(id: string, status: "active" | "rejected") {
    setBusyId(id);
    return new Promise<void>((resolve) => {
      start(async () => {
        const result = await setClientStatus({ clientId: id, status });
        if (result.ok) toast.success(result.message);
        else toast.error(result.error);
        setBusyId(null);
        resolve();
      });
    });
  }

  return (
    <ul className="divide-y">
      {clients.map((c) => (
        <li key={c.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="truncate font-medium">{c.fullName}</p>
            <p className="truncate text-sm text-muted-foreground">{c.email}{c.phone ? ` · ${c.phone}` : ""}</p>
            <p className="text-xs text-muted-foreground">Requested {c.requestedAt}</p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" loading={pending && busyId === c.id} disabled={pending} onClick={() => change(c.id, "active")}>
              <Check aria-hidden /> Approve
            </Button>
            <ConfirmDialog
              trigger={<Button size="sm" variant="outline" disabled={pending}><X aria-hidden /> Reject</Button>}
              title={`Reject ${c.fullName}?`}
              description="They will not be able to sign in. You can still approve them later from their profile."
              confirmLabel="Reject"
              destructive
              pending={pending && busyId === c.id}
              onConfirm={() => change(c.id, "rejected")}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
