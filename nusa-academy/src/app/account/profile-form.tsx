"use client";
import { useActionState } from "react";
import { FormMessage } from "@/components/ui/alert";
import { Field, Input, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { updateProfile } from "./actions";

export function ProfileForm({ profile }: { profile: { full_name: string; phone: string | null; preferred_language: string; email: string | null } }) {
  const [state, action] = useActionState(updateProfile, null);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label="Full name" htmlFor="full_name">
        <Input id="full_name" name="full_name" defaultValue={profile.full_name} autoComplete="name" required />
      </Field>
      <Field label="Email" htmlFor="email" hint="Contact the academy to change your sign-in email.">
        <Input id="email" defaultValue={profile.email ?? ""} disabled />
      </Field>
      <Field label="Mobile number" htmlFor="phone">
        <Input id="phone" name="phone" type="tel" defaultValue={profile.phone ?? ""} autoComplete="tel" placeholder="+60 12-345 6789" />
      </Field>
      <Field label="Language" htmlFor="preferred_language">
        <Select id="preferred_language" name="preferred_language" defaultValue={profile.preferred_language}>
          <option value="en">English</option>
          <option value="ms">Bahasa Melayu</option>
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
      </div>
    </form>
  );
}
