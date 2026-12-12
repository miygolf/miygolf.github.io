"use client";
import { useId } from "react";
import { FormMessage } from "@/components/ui/alert";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { GENDERS, LEVELS } from "./constants";
import { saveGolfProfileAction } from "./family-actions";

export type GolfProfile = {
  id: string;
  first_name: string;
  last_name: string;
  gender: string | null;
  experience_level: string;
  handicap: number | null;
  home_location_id: string | null;
  goals: string | null;
  learning_preferences: string | null;
  medical_notes: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
};

export function GolfProfileForm({ profile, locations }: { profile: GolfProfile; locations: { id: string; name: string }[] }) {
  const u = useId();
  const f = (k: string) => `${u}-${k}`;
  const { state, run, val, err } = useFormAction(saveGolfProfileAction, profile);
  return (
    <form action={run} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="id" value={profile.id} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label="First name" htmlFor={f("first_name")} error={err("first_name")}>
        <Input id={f("first_name")} name="first_name" defaultValue={val("first_name")} maxLength={60} required />
      </Field>
      <Field label="Last name" htmlFor={f("last_name")} error={err("last_name")}>
        <Input id={f("last_name")} name="last_name" defaultValue={val("last_name")} maxLength={60} />
      </Field>
      <Field label="Experience" htmlFor={f("experience_level")} error={err("experience_level")}>
        <Select id={f("experience_level")} name="experience_level" defaultValue={val("experience_level")}>
          {LEVELS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Handicap" htmlFor={f("handicap")} error={err("handicap")} hint="Leave empty if you have none.">
        <Input id={f("handicap")} name="handicap" type="number" step="0.1" min={-10} max={54} inputMode="decimal" defaultValue={val("handicap")} />
      </Field>
      <Field label="Gender" htmlFor={f("gender")} error={err("gender")}>
        <Select id={f("gender")} name="gender" defaultValue={val("gender")}>
          <option value="">Not given</option>
          {GENDERS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Home range" htmlFor={f("home_location_id")} error={err("home_location_id")}>
        <Select id={f("home_location_id")} name="home_location_id" defaultValue={val("home_location_id")}>
          <option value="">No preference</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Golf goals" htmlFor={f("goals")} error={err("goals")} className="sm:col-span-2" hint="What would you like to achieve? Your coach sees this.">
        <Textarea id={f("goals")} name="goals" rows={3} maxLength={2000} defaultValue={val("goals")} />
      </Field>
      <Field label="How I learn best" htmlFor={f("learning_preferences")} error={err("learning_preferences")} className="sm:col-span-2" hint="e.g. videos, demonstrations, short explanations.">
        <Textarea id={f("learning_preferences")} name="learning_preferences" rows={2} maxLength={2000} defaultValue={val("learning_preferences")} />
      </Field>
      <Field label="Health notes for the coach" htmlFor={f("medical_notes")} error={err("medical_notes")} className="sm:col-span-2" hint="Injuries, asthma, allergies… Seen only by your coaches and academy staff.">
        <Textarea id={f("medical_notes")} name="medical_notes" rows={2} maxLength={2000} defaultValue={val("medical_notes")} />
      </Field>
      <Field label="Emergency contact" htmlFor={f("emergency_contact_name")} error={err("emergency_contact_name")}>
        <Input id={f("emergency_contact_name")} name="emergency_contact_name" maxLength={120} defaultValue={val("emergency_contact_name")} />
      </Field>
      <Field label="Emergency phone" htmlFor={f("emergency_contact_phone")} error={err("emergency_contact_phone")}>
        <Input id={f("emergency_contact_phone")} name="emergency_contact_phone" type="tel" defaultValue={val("emergency_contact_phone")} placeholder="+60 12-345 6789" />
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton pendingText="Saving…">Save golf profile</SubmitButton>
      </div>
    </form>
  );
}
