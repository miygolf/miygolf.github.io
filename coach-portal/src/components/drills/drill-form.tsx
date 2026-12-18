"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveDrill } from "@/lib/drills/actions";
import { useAction } from "@/lib/use-action";

export interface DrillView { id: string | null; title: string; description: string; instructions: string; repetitions: string; durationMinutes: string }

export function DrillForm({ d }: { d: DrillView }) {
  const { ready, pending, error, fieldErrors, run } = useAction();
  const router = useRouter();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (n: string) => String(f.get(n) ?? "");
        run(() => saveDrill(d.id, { title: g("title"), description: g("description"), instructions: g("instructions"), repetitions: g("repetitions"), durationMinutes: g("durationMinutes") }),
          (r) => { if (!d.id && r.data?.id) router.push(`/coach/drills/${r.data.id}`); });
      }}
    >
      <Field id="dr-title" label="Name" error={fieldErrors.title}><Input id="dr-title" name="title" maxLength={160} defaultValue={d.title} placeholder="e.g. Gate drill for putting" /></Field>
      <Field id="dr-desc" label="Summary" hint="One or two lines the client sees in their list." error={fieldErrors.description}><Textarea id="dr-desc" name="description" rows={2} maxLength={2000} defaultValue={d.description} /></Field>
      <Field id="dr-instr" label="Instructions" hint="Step by step. Keep it short enough to read on the practice ground." error={fieldErrors.instructions}><Textarea id="dr-instr" name="instructions" rows={6} maxLength={5000} defaultValue={d.instructions} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="dr-reps" label="Repetitions (optional)" error={fieldErrors.repetitions}><Input id="dr-reps" name="repetitions" inputMode="numeric" defaultValue={d.repetitions} placeholder="20" /></Field>
        <Field id="dr-min" label="Minutes (optional)" error={fieldErrors.durationMinutes}><Input id="dr-min" name="durationMinutes" inputMode="numeric" defaultValue={d.durationMinutes} placeholder="10" /></Field>
      </div>
      {error && !Object.keys(fieldErrors).length && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <Button type="submit" loading={pending} disabled={!ready}>{d.id ? "Save drill" : "Create drill"}</Button>
    </form>
  );
}
