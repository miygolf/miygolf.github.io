"use client";
import { useState } from "react";
import { FormMessage } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { slugify } from "@/lib/forms";
import { formatMYR } from "@/lib/utils";
import { createProgrammeAction, saveProgrammeLocationsAction, updateProgrammeAction } from "./actions";
import { AUDIENCES, CATEGORIES, STAGES } from "./constants";
import type { ProgrammeRow } from "./queries";

export function ProgrammeForm({ base, programme }: { base: string; programme?: ProgrammeRow }) {
  const editing = Boolean(programme);
  const { state, run, val, on, err } = useFormAction(editing ? updateProgrammeAction : createProgrammeAction, {
    category: "private",
    audience: "all",
    default_duration_minutes: 60,
    max_participants: 1,
    sort_order: 100,
    auto_booking_enabled: true,
    is_active: true,
    ...(programme ?? {}),
  });
  const [slugTouched, setSlugTouched] = useState(editing);
  const [slug, setSlug] = useState(programme?.slug ?? "");

  return (
    <form action={run} className="space-y-5" noValidate>
      <input type="hidden" name="base" value={base} />
      {programme && <input type="hidden" name="id" value={programme.id} />}
      {programme && <input type="hidden" name="is_active_present" value="1" />}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Programme name" htmlFor="name" error={err("name")}>
          <Input
            id="name"
            name="name"
            defaultValue={val("name")}
            aria-invalid={!!err("name")}
            onChange={(e) => !slugTouched && setSlug(slugify(e.target.value))}
          />
        </Field>
        <Field label="Web address" htmlFor="slug" hint="Lowercase letters, numbers, dashes." error={err("slug")}>
          <Input
            id="slug"
            name="slug"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
          />
        </Field>
      </div>
      <Field label="Description" htmlFor="description" hint="What students get. Shown when they book.">
        <Textarea id="description" name="description" rows={3} defaultValue={val("description")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Category" htmlFor="category" error={err("category")}>
          <Select id="category" name="category" defaultValue={val("category")}>
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="For" htmlFor="audience">
          <Select id="audience" name="audience" defaultValue={val("audience")}>
            {AUDIENCES.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="NUSA stage focus (optional)" htmlFor="nusa_focus">
          <Select id="nusa_focus" name="nusa_focus" defaultValue={val("nusa_focus")}>
            <option value="">Any stage</option>
            {STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Lesson length (minutes)" htmlFor="default_duration_minutes" error={err("default_duration_minutes")}>
          <Input id="default_duration_minutes" name="default_duration_minutes" type="number" min={15} max={480} step={15} defaultValue={val("default_duration_minutes")} />
        </Field>
        <Field label="Students per lesson" htmlFor="max_participants" hint="1 = private lesson" error={err("max_participants")}>
          <Input id="max_participants" name="max_participants" type="number" min={1} max={50} defaultValue={val("max_participants")} />
        </Field>
        <Field label="Base price (RM)" htmlFor="base_price_myr" hint="Per lesson. Locations can override it." error={err("base_price_myr")}>
          <Input id="base_price_myr" name="base_price_myr" inputMode="decimal" defaultValue={val("base_price_myr")} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem] sm:items-start">
        <div className="space-y-3 rounded-xl border border-mist bg-paper/60 p-4">
          <Checkbox
            name="auto_booking_enabled"
            defaultChecked={on("auto_booking_enabled")}
            label={
              <>
                <span className="font-medium">Automatic booking</span>
                <span className="block text-slate">Off = every booking for this programme needs approval (e.g. assessments).</span>
              </>
            }
          />
          {editing && (
            <Checkbox
              name="is_active"
              defaultChecked={on("is_active")}
              label={
                <>
                  <span className="font-medium">Active</span>
                  <span className="block text-slate">Inactive programmes are hidden from students. Records stay.</span>
                </>
              }
            />
          )}
        </div>
        <Field label="List order" htmlFor="sort_order" hint="Lower shows first">
          <Input id="sort_order" name="sort_order" type="number" min={0} max={999} defaultValue={val("sort_order")} />
        </Field>
      </div>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{editing ? "Save changes" : "Create programme"}</SubmitButton>
      </div>
    </form>
  );
}

export function ProgrammeLocationsForm({
  programmeId,
  basePrice,
  locations,
  links,
}: {
  programmeId: string;
  basePrice: number | null;
  locations: { id: string; name: string; city: string; is_active: boolean }[];
  links: { location_id: string; price_myr: number | null }[];
}) {
  const initial: Record<string, string | boolean | null> = {};
  for (const l of links) {
    initial[`offer_${l.location_id}`] = true;
    initial[`price_${l.location_id}`] = l.price_myr === null ? null : String(l.price_myr);
  }
  const { state, run, val, on } = useFormAction(saveProgrammeLocationsAction, initial);

  if (locations.length === 0) return <p className="text-sm text-slate">Add a location first.</p>;
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="id" value={programmeId} />
      <FormMessage state={state} />
      <ul className="divide-y divide-mist rounded-xl border border-mist">
        {locations.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <input type="hidden" name="location_ids" value={l.id} />
            <Checkbox
              className="min-w-0 flex-1"
              name={`offer_${l.id}`}
              defaultChecked={on(`offer_${l.id}`)}
              label={
                <>
                  <span className="font-medium">{l.name}</span> {!l.is_active && <Badge>Closed</Badge>}
                  <span className="block text-slate">{l.city}</span>
                </>
              }
            />
            <div className="flex items-center gap-2">
              <span className="text-sm text-slate">RM</span>
              <Input
                aria-label={`Price at ${l.name}`}
                name={`price_${l.id}`}
                inputMode="decimal"
                placeholder={basePrice !== null ? String(basePrice) : "—"}
                defaultValue={val(`price_${l.id}`)}
                className="h-9 w-28 text-sm"
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate">
        Leave the price empty to use the base price{basePrice !== null ? ` (${formatMYR(basePrice)})` : ""}.
      </p>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Save locations & prices</SubmitButton>
      </div>
    </form>
  );
}
