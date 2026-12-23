"use client";
import Link from "next/link";
import { useActionState } from "react";
import { FormMessage } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { registerJunior } from "../actions";

/** `next`: the lesson being booked when this form was opened; saving carries on with it. */
export function JuniorForm({ academy, next }: { academy: string; next?: string | null }) {
  const [state, action] = useActionState(registerJunior, null);
  const fe = state?.fieldErrors ?? {};
  const v = state?.values ?? {};
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label="First name" htmlFor="first_name" error={fe.first_name}>
        <Input id="first_name" name="first_name" required aria-invalid={!!fe.first_name} defaultValue={v.first_name} />
      </Field>
      <Field label="Last name" htmlFor="last_name">
        <Input id="last_name" name="last_name" defaultValue={v.last_name} />
      </Field>
      <Field label="Date of birth" htmlFor="date_of_birth" error={fe.date_of_birth}>
        <Input id="date_of_birth" name="date_of_birth" type="date" max={today} required aria-invalid={!!fe.date_of_birth} defaultValue={v.date_of_birth} />
      </Field>
      <Field label="Gender" htmlFor="gender" hint="Optional">
        <Select key={`g${v.gender ?? ""}`} id="gender" name="gender" defaultValue={v.gender ?? ""}>
          <option value="">Prefer not to say</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
        </Select>
      </Field>
      <Field label="Your relationship" htmlFor="relationship" className="sm:col-span-2">
        <Select key={`r${v.relationship ?? ""}`} id="relationship" name="relationship" defaultValue={v.relationship ?? "mother"}>
          <option value="mother">Mother</option>
          <option value="father">Father</option>
          <option value="guardian">Legal guardian</option>
          <option value="grandparent">Grandparent</option>
          <option value="other">Other</option>
        </Select>
      </Field>
      <div className="space-y-3 rounded-xl border border-mist bg-paper p-4 sm:col-span-2">
        <p className="text-sm font-semibold">Consent (PDPA 2010)</p>
        <Checkbox
          name="guardian_consent"
          label={`I am this child's parent or legal guardian and I consent to ${academy} processing their personal data for coaching, as described in the privacy notice.`}
        />
        {fe.guardian_consent && <p className="text-sm text-danger">{fe.guardian_consent}</p>}
        <Checkbox name="video_consent" defaultChecked={v.video_consent === "on"} label="I consent to coaches recording swing videos of my child for coaching feedback (optional — you can withdraw it later)." />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <SubmitButton pendingText="Registering…">{next ? "Save and carry on booking" : "Register junior"}</SubmitButton>
        <Link href="/parent" className={buttonClass("ghost")}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
