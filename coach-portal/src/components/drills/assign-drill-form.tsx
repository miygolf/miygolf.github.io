"use client";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { assignDrill } from "@/lib/drills/actions";
import { useAction } from "@/lib/use-action";

type Option = { id: string; name: string };

/** Assign from either side: give `clients` (drill is fixed) or `drills` (client is fixed). */
export function AssignDrillForm({ clientId, drillId, clients, drills, today }: { clientId?: string; drillId?: string; clients?: Option[]; drills?: Option[]; today: string }) {
  const { ready, pending, error, fieldErrors, run } = useAction();
  const form = useRef<HTMLFormElement>(null);
  const uid = clientId ?? drillId ?? "x";
  return (
    <form
      ref={form}
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (n: string) => String(f.get(n) ?? "");
        run(() => assignDrill({ clientId: clientId ?? g("clientId"), drillId: drillId ?? g("drillId"), dueDate: g("dueDate"), coachNote: g("coachNote") }), () => form.current?.reset());
      }}
    >
      {clients && (
        <Field id={`ad-client-${uid}`} label="Client" error={fieldErrors.clientId}>
          <Select id={`ad-client-${uid}`} name="clientId" defaultValue=""><option value="">Choose a client…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </Field>
      )}
      {drills && (
        <Field id={`ad-drill-${uid}`} label="Drill" error={fieldErrors.drillId}>
          <Select id={`ad-drill-${uid}`} name="drillId" defaultValue=""><option value="">Choose a drill…</option>{drills.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`ad-due-${uid}`} label="Due (optional)" error={fieldErrors.dueDate}><Input id={`ad-due-${uid}`} name="dueDate" type="date" min={today} /></Field>
        <Field id={`ad-note-${uid}`} label="Note to client (optional)" error={fieldErrors.coachNote}><Input id={`ad-note-${uid}`} name="coachNote" maxLength={1000} placeholder="e.g. Focus on a slow takeaway" /></Field>
      </div>
      {error && !Object.keys(fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <Button type="submit" size="sm" loading={pending} disabled={!ready}>Assign drill</Button>
    </form>
  );
}
