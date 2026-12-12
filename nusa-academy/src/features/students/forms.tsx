"use client";
import { useState } from "react";
import { Link2, Plus } from "lucide-react";
import { FormMessage } from "@/components/ui/alert";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { assignCoachAction, createStudentAction, linkGuardianAction, setStudentStatusAction, updateStudentAction } from "./actions";
import { GENDERS, LEVELS, RELATIONSHIPS, STATUSES } from "./constants";
import type { StudentRow } from "./queries";

type Option = { id: string; name: string };

function PersonFields({
  val, err, locations, hasLogin,
}: { val: (k: string) => string; err: (k: string) => string | undefined; locations: Option[]; hasLogin?: boolean }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" htmlFor="first_name" error={err("first_name")}>
          <Input id="first_name" name="first_name" autoComplete="off" defaultValue={val("first_name")} aria-invalid={!!err("first_name")} />
        </Field>
        <Field label="Last name" htmlFor="last_name">
          <Input id="last_name" name="last_name" autoComplete="off" defaultValue={val("last_name")} />
        </Field>
        <Field label="Date of birth" htmlFor="date_of_birth" hint="Under 18 = junior (guardian consent)." error={err("date_of_birth")}>
          <Input id="date_of_birth" name="date_of_birth" type="date" defaultValue={val("date_of_birth")} aria-invalid={!!err("date_of_birth")} />
        </Field>
        <Field label="Gender (optional)" htmlFor="gender">
          <Select id="gender" name="gender" defaultValue={val("gender")}>
            <option value="">—</option>
            {GENDERS.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Golf level" htmlFor="experience_level">
          <Select id="experience_level" name="experience_level" defaultValue={val("experience_level") || "new_to_golf"}>
            {LEVELS.map((l) => (
              <option key={l.key} value={l.key}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Home location" htmlFor="home_location_id">
          <Select id="home_location_id" name="home_location_id" defaultValue={val("home_location_id")}>
            <option value="">Not set</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Contact email (optional)"
          htmlFor="contact_email"
          hint={hasLogin ? "The student also has their own login email." : "For students without an app login."}
          error={err("contact_email")}
        >
          <Input id="contact_email" name="contact_email" type="email" defaultValue={val("contact_email")} aria-invalid={!!err("contact_email")} />
        </Field>
        <Field label="Contact phone (optional)" htmlFor="contact_phone" error={err("contact_phone")}>
          <Input id="contact_phone" name="contact_phone" type="tel" defaultValue={val("contact_phone")} aria-invalid={!!err("contact_phone")} />
        </Field>
        <Field label="Emergency / guardian contact name" htmlFor="emergency_contact_name">
          <Input id="emergency_contact_name" name="emergency_contact_name" defaultValue={val("emergency_contact_name")} />
        </Field>
        <Field label="Emergency / guardian phone" htmlFor="emergency_contact_phone" error={err("emergency_contact_phone")}>
          <Input
            id="emergency_contact_phone"
            name="emergency_contact_phone"
            type="tel"
            defaultValue={val("emergency_contact_phone")}
            aria-invalid={!!err("emergency_contact_phone")}
          />
        </Field>
      </div>
    </>
  );
}

export function NewStudentForm({ base, locations }: { base: string; locations: Option[] }) {
  const { state, run, val, on, err } = useFormAction(createStudentAction, { experience_level: "new_to_golf" });
  return (
    <form action={run} className="space-y-6" noValidate>
      <input type="hidden" name="base" value={base} />
      <FormMessage state={state} />
      <PersonFields val={val} err={err} locations={locations} />
      <fieldset className="space-y-4 rounded-xl border border-mist bg-paper/60 p-4">
        <legend className="px-1 text-sm font-semibold">PDPA consent</legend>
        <p className="text-sm text-slate">
          The student (or a parent / guardian for under-18s) must agree to the academy&apos;s privacy notice before you store their
          details. Record how and by whom consent was given.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How was consent given?" htmlFor="consent_method" error={err("consent_method")}>
            <Select id="consent_method" name="consent_method" defaultValue={val("consent_method")}>
              <option value="">Choose…</option>
              <option value="paper_form">Signed paper form</option>
              <option value="email">By email</option>
              <option value="verbal">Verbally (in person / phone)</option>
            </Select>
          </Field>
          <Field label="Given by (full name)" htmlFor="consent_given_by" hint="The student, or the parent / guardian." error={err("consent_given_by")}>
            <Input id="consent_given_by" name="consent_given_by" defaultValue={val("consent_given_by")} aria-invalid={!!err("consent_given_by")} />
          </Field>
        </div>
        <Checkbox
          name="consent_confirm"
          defaultChecked={on("consent_confirm")}
          label="I confirm this person agreed to the privacy notice and to the academy storing these details."
        />
        {err("confirm") && <p className="text-sm text-danger">{err("confirm")}</p>}
        <Checkbox name="video_consent" defaultChecked={on("video_consent")} label="They also agreed to swing videos being recorded (optional)." />
      </fieldset>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Add student</SubmitButton>
      </div>
    </form>
  );
}

export function EditStudentForm({ student, locations, readOnly }: { student: StudentRow; locations: Option[]; readOnly?: boolean }) {
  const { state, run, val, err } = useFormAction(updateStudentAction, { ...student });
  return (
    <form action={run} className="space-y-5" noValidate>
      <input type="hidden" name="id" value={student.id} />
      <FormMessage state={state} />
      <fieldset disabled={readOnly} className="space-y-5">
        <PersonFields val={val} err={err} locations={locations} hasLogin={Boolean(student.profile_id)} />
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <Field label="Handicap" htmlFor="handicap" error={err("handicap")}>
            <Input id="handicap" name="handicap" inputMode="decimal" defaultValue={val("handicap")} />
          </Field>
          <Field label="Goals" htmlFor="goals">
            <Input id="goals" name="goals" defaultValue={val("goals")} />
          </Field>
        </div>
        <Field label="Learning preferences" htmlFor="learning_preferences">
          <Textarea id="learning_preferences" name="learning_preferences" rows={2} defaultValue={val("learning_preferences")} />
        </Field>
        <Field label="Medical notes" htmlFor="medical_notes" hint="Private: visible to academy staff and the student's coaches only.">
          <Textarea id="medical_notes" name="medical_notes" rows={2} defaultValue={val("medical_notes")} />
        </Field>
      </fieldset>
      {!readOnly && (
        <div className="flex justify-end">
          <SubmitButton pendingText="Saving…">Save student</SubmitButton>
        </div>
      )}
    </form>
  );
}

export function StatusForm({ studentId, status }: { studentId: string; status: string }) {
  const { state, run } = useFormAction(setStudentStatusAction);
  const [value, setValue] = useState(status);
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="id" value={studentId} />
      <div className="flex gap-2">
        <Select name="status" aria-label="Student status" value={value} onChange={(e) => setValue(e.target.value)} className="h-10 text-sm">
          {STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </Select>
        <SubmitButton size="sm" variant="secondary" className="h-10" disabled={value === status} pendingText="Saving…">
          Update
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function LinkGuardianForm({ studentId }: { studentId: string }) {
  const { state, run, val, err } = useFormAction(linkGuardianAction, { relationship: "mother" });
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="student_id" value={studentId} />
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label="Parent's account email" htmlFor="guardian_email" error={err("email")}>
          <Input id="guardian_email" name="email" type="email" defaultValue={val("email")} placeholder="parent@example.com" />
        </Field>
        <Field label="Relationship" htmlFor="relationship">
          <Select id="relationship" name="relationship" defaultValue={val("relationship")}>
            {RELATIONSHIPS.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Checkbox name="can_book" defaultChecked label="Can book lessons for this student" />
        <SubmitButton variant="secondary" pendingText="Linking…">
          <Link2 className="h-4 w-4" /> Link guardian
        </SubmitButton>
      </div>
      <p className="text-xs text-slate">The parent must already have a Parent / Guardian account.</p>
    </form>
  );
}

export function AssignCoachForm({ studentId, coaches, hasPrimary }: { studentId: string; coaches: { id: string; display_name: string }[]; hasPrimary: boolean }) {
  const { state, run } = useFormAction(assignCoachAction);
  if (coaches.length === 0) return <p className="text-sm text-slate">No other active coaches to assign.</p>;
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="student_id" value={studentId} />
      <div className="flex gap-2">
        <Select name="coach_id" aria-label="Coach to assign" defaultValue="" className="h-10 text-sm">
          <option value="" disabled>
            Assign a coach…
          </option>
          {coaches.map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
            </option>
          ))}
        </Select>
        <SubmitButton size="sm" variant="secondary" className="h-10" pendingText="Assigning…">
          <Plus className="h-4 w-4" /> Assign
        </SubmitButton>
      </div>
      <Checkbox name="is_primary" defaultChecked={!hasPrimary} label="Main coach (replaces the current main coach)" />
      <FormMessage state={state} />
    </form>
  );
}
