"use client";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteMedia } from "@/lib/lessons/actions";
import { useAction } from "@/lib/use-action";

export function DeleteMediaButton({ id }: { id: string }) {
  const del = useAction();
  return (
    <ConfirmDialog
      trigger={<Button size="sm" variant="ghost" aria-label="Delete file" disabled={del.pending || !del.ready}><Trash2 aria-hidden /></Button>}
      title="Delete this file?" description="It is removed from storage and from the lesson. This cannot be undone." confirmLabel="Delete" destructive pending={del.pending}
      onConfirm={() => del.run(() => deleteMedia({ mediaId: id }))}
    />
  );
}
