"use client";
import { Plus } from "lucide-react";
import { FormMessage } from "@/components/ui/alert";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { addCoachLocationAction, saveCoachPricesAction, updateCoachAction } from "./actions";
import type { CoachRow } from "./queries";
import { VideoAppFields } from "@/features/video-app/fields";

export function CoachForm({ coach, readOnly }: { coach: CoachRow; readOnly?: boolean }) {
  const { state, run, val, on, err } = useFormAction(updateCoachAction, {
    ...coach,
    specialties: coach.specialties.join(", "),
  });
  return (
    <form action={run} className="space-y-5" noValidate>
      <input type="hidden" name="id" value={coach.id} />
      <FormMessage state={state} />
      <fieldset disabled={readOnly} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name shown to students" htmlFor="display_name" error={err("display_name")}>
            <Input id="display_name" name="display_name" defaultValue={val("display_name")} aria-invalid={!!err("display_name")} />
          </Field>
          <Field label="Title (optional)" htmlFor="title" hint="e.g. Head Coach, PGA Professional">
            <Input id="title" name="title" defaultValue={val("title")} />
          </Field>
        </div>
        <Field label="Bio" htmlFor="bio" hint="Shown on the booking page." error={err("bio")}>
          <Textarea id="bio" name="bio" rows={4} defaultValue={val("bio")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Specialties" htmlFor="specialties" hint="Separate with commas, e.g. Short game, Juniors, Putting" error={err("specialties")}>
            <Input id="specialties" name="specialties" defaultValue={val("specialties")} />
          </Field>
          <Field label="Default lesson length (minutes)" htmlFor="default_lesson_minutes" error={err("default_lesson_minutes")}>
            <Input id="default_lesson_minutes" name="default_lesson_minutes" type="number" min={15} max={480} step={15} defaultValue={val("default_lesson_minutes")} />
          </Field>
        </div>
        <Field label="Certifications (optional)" htmlFor="certifications">
          <Input id="certifications" name="certifications" defaultValue={val("certifications")} />
        </Field>
        <section aria-labelledby="coach-video-app" className="space-y-3">
          <div>
            <h3 id="coach-video-app" className="text-sm font-semibold">Swing video app (optional)</h3>
            <p className="text-xs text-slate">The coach&apos;s own profile link. Their students get a menu tab to it. Empty: the academy&apos;s link (Settings → Swing videos).</p>
          </div>
          <VideoAppFields val={val} err={err} />
        </section>
        <div className="space-y-3 rounded-xl border border-mist bg-paper/60 p-4">
          <Checkbox
            name="auto_booking_enabled"
            defaultChecked={on("auto_booking_enabled")}
            label={
              <>
                <span className="font-medium">Automatic booking</span>
                <span className="block text-slate">Off = the coach approves every booking request.</span>
              </>
            }
          />
          <Checkbox
            name="is_active"
            defaultChecked={on("is_active")}
            label={
              <>
                <span className="font-medium">Active</span>
                <span className="block text-slate">Inactive coaches cannot be booked or assigned new students. Their records stay.</span>
              </>
            }
          />
        </div>
      </fieldset>
      {!readOnly && (
        <div className="flex justify-end">
          <SubmitButton pendingText="Saving…">Save coach</SubmitButton>
        </div>
      )}
    </form>
  );
}

export function AddCoachLocationForm({ coachId, options }: { coachId: string; options: { id: string; name: string }[] }) {
  const { state, run } = useFormAction(addCoachLocationAction);
  if (options.length === 0) return <p className="text-sm text-slate">The coach works at every location.</p>;
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="coach_id" value={coachId} />
      <div className="flex gap-2">
        <Select name="location_id" aria-label="Location to add" defaultValue="" className="h-10 text-sm">
          <option value="" disabled>
            Add a location…
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
        <SubmitButton size="sm" variant="secondary" className="h-10" pendingText="Adding…">
          <Plus className="h-4 w-4" /> Add
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function CoachPricesForm({
  coachId,
  programmes,
  prices,
  readOnly,
}: {
  coachId: string;
  programmes: { id: string; name: string; base_price_myr: number | null }[];
  prices: Record<string, number>;
  readOnly?: boolean;
}) {
  const { state, run } = useFormAction(saveCoachPricesAction);
  return (
    <form action={run} className="space-y-4" noValidate>
      <input type="hidden" name="coach_id" value={coachId} />
      <FormMessage state={state} />
      <fieldset disabled={readOnly} className="space-y-3">
        {programmes.map((p) => (
          <Field key={p.id} label={`${p.name} (RM)`} htmlFor={`price_${p.id}`} hint={p.base_price_myr !== null ? `Normal price RM ${p.base_price_myr}` : "No normal price"}>
            <Input id={`price_${p.id}`} name={`price_${p.id}`} inputMode="decimal" defaultValue={prices[p.id] ?? ""} placeholder="Same as normal" />
          </Field>
        ))}
      </fieldset>
      {!readOnly && (
        <div className="flex justify-end">
          <SubmitButton pendingText="Saving…">Save prices</SubmitButton>
        </div>
      )}
    </form>
  );
}
