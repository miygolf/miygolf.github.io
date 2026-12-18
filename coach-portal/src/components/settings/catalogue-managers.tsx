"use client";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveLessonType, saveLocation, setLessonTypeActive, setLocationActive } from "@/lib/settings/actions";
import { useAction } from "@/lib/use-action";

export interface LocationView { id: string; name: string; address: string; notes: string; active: boolean }
export interface LessonTypeView { id: string; name: string; description: string; durationMinutes: number; priceText: string; priceLabel: string; active: boolean }

function LocationForm({ initial, onDone }: { initial?: LocationView; onDone: () => void }) {
  const { ready, pending, fieldErrors, run } = useAction();
  return (
    <form
      className="space-y-3 rounded-lg border bg-background p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        run(() => saveLocation(initial?.id ?? null, { name: String(f.get("name")), address: String(f.get("address")), notes: String(f.get("notes")) }), onDone);
      }}
    >
      <Field id={`loc-name-${initial?.id ?? "new"}`} label="Name" error={fieldErrors.name}><Input id={`loc-name-${initial?.id ?? "new"}`} name="name" defaultValue={initial?.name} /></Field>
      <Field id={`loc-addr-${initial?.id ?? "new"}`} label="Address (optional)" error={fieldErrors.address}><Input id={`loc-addr-${initial?.id ?? "new"}`} name="address" defaultValue={initial?.address} /></Field>
      <Field id={`loc-notes-${initial?.id ?? "new"}`} label="Notes for clients (optional)" error={fieldErrors.notes}><Textarea id={`loc-notes-${initial?.id ?? "new"}`} name="notes" rows={2} defaultValue={initial?.notes} /></Field>
      <div className="flex gap-2"><Button type="submit" size="sm" loading={pending} disabled={!ready}>Save</Button><Button type="button" size="sm" variant="outline" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

export function LocationsManager({ locations }: { locations: LocationView[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const toggle = useAction();
  return (
    <div className="space-y-3">
      {locations.length === 0 && <p className="text-sm text-muted-foreground">No locations yet. Add the places you coach so clients can book them.</p>}
      <ul className="space-y-2">
        {locations.map((l) => (
          <li key={l.id}>
            {editing === l.id ? <LocationForm initial={l} onDone={() => setEditing(null)} /> : (
              <Card className="flex items-center gap-3 p-3.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{l.name}{!l.active && <Badge variant="neutral">Hidden</Badge>}</p>
                  {l.address && <p className="truncate text-sm text-muted-foreground">{l.address}</p>}
                </div>
                <Button size="sm" variant="ghost" aria-label={`Edit ${l.name}`} onClick={() => setEditing(l.id)}><Pencil aria-hidden /></Button>
                <Button size="sm" variant="outline" disabled={toggle.pending || !toggle.ready} onClick={() => toggle.run(() => setLocationActive(l.id, !l.active))}>{l.active ? "Hide" : "Show"}</Button>
              </Card>
            )}
          </li>
        ))}
      </ul>
      {editing === "new" ? <LocationForm onDone={() => setEditing(null)} /> : <Button size="sm" variant="secondary" onClick={() => setEditing("new")}><Plus aria-hidden /> Add location</Button>}
    </div>
  );
}

function LessonTypeForm({ initial, onDone }: { initial?: LessonTypeView; onDone: () => void }) {
  const { ready, pending, fieldErrors, run } = useAction();
  const k = initial?.id ?? "new";
  return (
    <form
      className="space-y-3 rounded-lg border bg-background p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        run(() => saveLessonType(initial?.id ?? null, { name: String(f.get("name")), description: String(f.get("description")), durationMinutes: String(f.get("durationMinutes")), price: String(f.get("price")) }), onDone);
      }}
    >
      <Field id={`lt-name-${k}`} label="Name" error={fieldErrors.name}><Input id={`lt-name-${k}`} name="name" defaultValue={initial?.name} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id={`lt-dur-${k}`} label="Length (minutes)" error={fieldErrors.durationMinutes}><Input id={`lt-dur-${k}`} name="durationMinutes" inputMode="numeric" defaultValue={initial?.durationMinutes ?? 60} /></Field>
        <Field id={`lt-price-${k}`} label="Price (RM)" error={fieldErrors.price} hint="Shown to clients and used when recording payments."><Input id={`lt-price-${k}`} name="price" inputMode="decimal" defaultValue={initial?.priceText ?? ""} /></Field>
      </div>
      <Field id={`lt-desc-${k}`} label="Description (optional)" error={fieldErrors.description}><Textarea id={`lt-desc-${k}`} name="description" rows={2} defaultValue={initial?.description} /></Field>
      <div className="flex gap-2"><Button type="submit" size="sm" loading={pending} disabled={!ready}>Save</Button><Button type="button" size="sm" variant="outline" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

export function LessonTypesManager({ types }: { types: LessonTypeView[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const toggle = useAction();
  return (
    <div className="space-y-3">
      {types.length === 0 && <p className="text-sm text-muted-foreground">No lesson types yet. Clients cannot book until you add one.</p>}
      <ul className="space-y-2">
        {types.map((t) => (
          <li key={t.id}>
            {editing === t.id ? <LessonTypeForm initial={t} onDone={() => setEditing(null)} /> : (
              <Card className="flex items-center gap-3 p-3.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{t.name}{!t.active && <Badge variant="neutral">Hidden</Badge>}</p>
                  <p className="text-sm text-muted-foreground">{t.durationMinutes} min · {t.priceLabel}</p>
                </div>
                <Button size="sm" variant="ghost" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t.id)}><Pencil aria-hidden /></Button>
                <Button size="sm" variant="outline" disabled={toggle.pending || !toggle.ready} onClick={() => toggle.run(() => setLessonTypeActive(t.id, !t.active))}>{t.active ? "Hide" : "Show"}</Button>
              </Card>
            )}
          </li>
        ))}
      </ul>
      {editing === "new" ? <LessonTypeForm onDone={() => setEditing(null)} /> : <Button size="sm" variant="secondary" onClick={() => setEditing("new")}><Plus aria-hidden /> Add lesson type</Button>}
    </div>
  );
}
