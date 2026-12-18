"use client";
import { useState, useTransition } from "react";
import { Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Textarea } from "@/components/ui/textarea";
import { addCoachNote, deleteCoachNote } from "@/lib/clients/actions";

export interface NoteView { id: string; note: string; createdAt: string }

export function CoachNotes({ clientId, notes }: { clientId: string; notes: NoteView[] }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [deleting, startDelete] = useTransition();

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="size-3.5" aria-hidden /> Only you can see these notes.</p>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addCoachNote({ clientId, note: text });
            if (r.ok) { setText(""); toast.success(r.message); } else toast.error(r.error);
          });
        }}
      >
        <label htmlFor="new-note" className="sr-only">New private note</label>
        <Textarea id="new-note" rows={3} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a private note…" />
        <Button type="submit" size="sm" loading={pending} disabled={!text.trim()}>Save note</Button>
      </form>
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <ul className="space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg border bg-background p-3">
              <p className="whitespace-pre-wrap text-sm">{n.note}</p>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{n.createdAt}</span>
                <ConfirmDialog
                  trigger={<Button variant="ghost" size="sm" disabled={deleting} aria-label="Delete note"><Trash2 aria-hidden /></Button>}
                  title="Delete this note?" description="This cannot be undone." confirmLabel="Delete" destructive pending={deleting}
                  onConfirm={() => new Promise<void>((resolve) => startDelete(async () => {
                    const r = await deleteCoachNote(n.id, clientId);
                    if (r.ok) toast.success(r.message); else toast.error(r.error);
                    resolve();
                  }))}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
