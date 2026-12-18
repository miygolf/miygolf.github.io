"use client";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { removeAssignment } from "@/lib/drills/actions";
import { useAction } from "@/lib/use-action";

export function RemoveAssignmentButton({ id }: { id: string }) {
  const del = useAction();
  return (
    <ConfirmDialog
      trigger={<Button type="button" size="sm" variant="ghost" aria-label="Remove assignment" disabled={!del.ready || del.pending}><X aria-hidden /></Button>}
      title="Take this drill back?" description="The client will no longer see it in their practice list." confirmLabel="Remove" destructive pending={del.pending}
      onConfirm={() => del.run(() => removeAssignment({ id }))}
    />
  );
}
