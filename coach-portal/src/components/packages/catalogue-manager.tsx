"use client";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { savePackage, setPackageActive } from "@/lib/packages/actions";
import { useAction } from "@/lib/use-action";

export interface PackageView { id: string; name: string; description: string; priceText: string; priceLabel: string; totalCredits: number; validityDays: number; active: boolean }

function PackageForm({ initial, onDone }: { initial?: PackageView; onDone: () => void }) {
  const { ready, pending, fieldErrors, run } = useAction();
  const k = initial?.id ?? "new";
  return (
    <form
      className="space-y-3 rounded-lg border bg-background p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (n: string) => String(f.get(n) ?? "");
        run(() => savePackage(initial?.id ?? null, { name: g("name"), description: g("description"), price: g("price"), totalCredits: g("totalCredits"), validityDays: g("validityDays") }), onDone);
      }}
    >
      <Field id={`pk-name-${k}`} label="Name" error={fieldErrors.name}><Input id={`pk-name-${k}`} name="name" defaultValue={initial?.name} placeholder="e.g. 5-lesson package" /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id={`pk-price-${k}`} label="Price (RM)" error={fieldErrors.price}><Input id={`pk-price-${k}`} name="price" inputMode="decimal" defaultValue={initial?.priceText} /></Field>
        <Field id={`pk-credits-${k}`} label="Lessons" error={fieldErrors.totalCredits}><Input id={`pk-credits-${k}`} name="totalCredits" inputMode="numeric" defaultValue={initial?.totalCredits ?? 5} /></Field>
        <Field id={`pk-days-${k}`} label="Valid for (days)" error={fieldErrors.validityDays}><Input id={`pk-days-${k}`} name="validityDays" inputMode="numeric" defaultValue={initial?.validityDays ?? 180} /></Field>
      </div>
      <Field id={`pk-desc-${k}`} label="Description (optional)" error={fieldErrors.description}><Textarea id={`pk-desc-${k}`} name="description" rows={2} defaultValue={initial?.description} /></Field>
      {initial && <p className="text-xs text-muted-foreground">Changes apply to future sales only. Packages already sold keep the price, lessons and expiry they were sold with.</p>}
      <div className="flex gap-2"><Button type="submit" size="sm" loading={pending} disabled={!ready}>Save</Button><Button type="button" size="sm" variant="outline" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

export function CatalogueManager({ packages }: { packages: PackageView[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const toggle = useAction();
  return (
    <div className="space-y-3">
      {packages.length === 0 && <p className="text-sm text-muted-foreground">No packages yet. Add the bundles you sell (for example 5 lessons valid for 6 months).</p>}
      <ul className="space-y-2">
        {packages.map((p) => (
          <li key={p.id}>
            {editing === p.id ? <PackageForm initial={p} onDone={() => setEditing(null)} /> : (
              <Card className="flex items-center gap-3 p-3.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{p.name}{!p.active && <Badge variant="neutral">Hidden</Badge>}</p>
                  <p className="text-sm text-muted-foreground">{p.totalCredits} lessons · {p.priceLabel} · valid {p.validityDays} days</p>
                </div>
                <Button size="sm" variant="ghost" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p.id)}><Pencil aria-hidden /></Button>
                <Button size="sm" variant="outline" disabled={toggle.pending || !toggle.ready} onClick={() => toggle.run(() => setPackageActive(p.id, !p.active))}>{p.active ? "Hide" : "Show"}</Button>
              </Card>
            )}
          </li>
        ))}
      </ul>
      {editing === "new" ? <PackageForm onDone={() => setEditing(null)} /> : <Button size="sm" variant="secondary" onClick={() => setEditing("new")}><Plus aria-hidden /> Add package</Button>}
    </div>
  );
}
