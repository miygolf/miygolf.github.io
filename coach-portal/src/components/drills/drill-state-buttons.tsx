"use client";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteDrill, setDrillActive } from "@/lib/drills/actions";
import { useAction } from "@/lib/use-action";

export function DrillStateButtons({ id, active }: { id: string; active: boolean }) {
  const toggle = useAction();
  const del = useAction();
  const router = useRouter();
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" loading={toggle.pending} disabled={!toggle.ready} onClick={() => toggle.run(() => setDrillActive({ id, active: !active }))}>
        {active ? <><Archive aria-hidden /> Archive</> : <><ArchiveRestore aria-hidden /> Restore</>}
      </Button>
      <ConfirmDialog
        trigger={<Button type="button" size="sm" variant="ghost" disabled={!del.ready || del.pending}><Trash2 aria-hidden /> Delete</Button>}
        title="Delete this drill?" description="This only works for a drill that has never been assigned. Otherwise archive it." confirmLabel="Delete" destructive pending={del.pending}
        onConfirm={() => del.run(() => deleteDrill({ id }), () => router.push("/coach/drills"))}
      />
    </div>
  );
}
