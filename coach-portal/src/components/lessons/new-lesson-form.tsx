"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { createLesson } from "@/lib/lessons/actions";
import { useAction } from "@/lib/use-action";

export function NewLessonForm({ clients, locations, today }: { clients: { id: string; name: string }[]; locations: { id: string; name: string }[]; today: string }) {
  const { ready, pending, error, fieldErrors, run } = useAction();
  const router = useRouter();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (n: string) => String(f.get(n) ?? "");
        run(() => createLesson({ clientId: g("clientId"), date: g("date"), time: g("time"), locationId: g("locationId"), durationMinutes: g("durationMinutes") }), (r) => { if (r.data?.id) router.push(`/coach/lessons/${r.data.id}`); });
      }}
    >
      <Field id="nl-client" label="Client" error={fieldErrors.clientId}><Select id="nl-client" name="clientId" defaultValue=""><option value="">Choose a client…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="nl-date" label="Date" error={fieldErrors.date}><Input id="nl-date" name="date" type="date" defaultValue={today} max={today} /></Field>
        <Field id="nl-time" label="Start time (Malaysia time)" error={fieldErrors.time}><Input id="nl-time" name="time" type="time" defaultValue="09:00" /></Field>
        <Field id="nl-loc" label="Location (optional)" error={fieldErrors.locationId}><Select id="nl-loc" name="locationId" defaultValue=""><option value="">Not set</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field id="nl-dur" label="Length (minutes)" error={fieldErrors.durationMinutes}><Input id="nl-dur" name="durationMinutes" inputMode="numeric" defaultValue="60" /></Field>
      </div>
      {error && !Object.keys(fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Lessons from bookings are created automatically when you mark them completed. Use this for sessions that were not booked through the portal.</p>
      <Button type="submit" loading={pending} disabled={!ready}>Create lesson record</Button>
    </form>
  );
}
