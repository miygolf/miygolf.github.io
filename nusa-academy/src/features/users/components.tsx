"use client";
import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { FormMessage } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { grantRoleAction, inviteUserAction, resendInviteAction } from "./actions";
import type { RoleKey } from "@/lib/auth/types";
import { ROLE_OPTIONS, canChangeRole, canGrantRole } from "./roles";

/** For people who have not set up their account yet: a fresh invite link. */
export function ResendInvite({ userId, invite }: { userId: string; invite: boolean }) {
  const [state, action] = useActionState(resendInviteAction, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="user_id" value={userId} />
      <SubmitButton size="sm" variant="secondary" pendingText="Sending…" data-testid={invite ? "resend-invite" : "send-password-link"}>
        {invite ? "Resend invite" : "Send password link"}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function GrantRoleForm({
  userId,
  existing,
  viewer,
  target,
  self = false,
}: {
  userId: string;
  existing: string[];
  viewer: RoleKey[];
  target: RoleKey[];
  self?: boolean;
}) {
  const [state, action] = useActionState(grantRoleAction, null);
  const options = ROLE_OPTIONS.filter((r) => !existing.includes(r.key) && canChangeRole(viewer, target, r.key, self));
  if (options.length === 0) return null;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="user_id" value={userId} />
      <div className="flex gap-2">
        <Select name="role" aria-label="Role to add" className="h-9 text-sm" defaultValue={options[0]!.key}>
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </Select>
        <SubmitButton size="sm" variant="secondary" pendingText="Adding…">
          <Plus className="h-4 w-4" /> Add role
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function InviteUserPanel({ viewer }: { viewer: RoleKey[] }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(inviteUserAction, null);
  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Invite user
      </Button>
    );
  }
  return (
    <div className="w-full rounded-2xl border border-mist bg-white p-5 shadow-[var(--shadow-card)] sm:w-[28rem]">
      <h2 className="font-semibold">Invite a user</h2>
      <p className="mt-0.5 text-sm text-slate">They get an email to set a password, then sign in with this role.</p>
      <form action={action} className="mt-4 space-y-3">
        <FormMessage state={state} />
        <Field label="Full name" htmlFor="invite_name">
          <Input id="invite_name" name="full_name" required />
        </Field>
        <Field label="Email" htmlFor="invite_email">
          <Input id="invite_email" name="email" type="email" required />
        </Field>
        <Field label="Role" htmlFor="invite_role">
          <Select id="invite_role" name="role" defaultValue="coach">
            <option value="coach">Coach</option>
            {canGrantRole(viewer, "manager") && <option value="manager">Manager</option>}
            <option value="student">Student (adult)</option>
            <option value="parent">Parent / Guardian</option>
            {canGrantRole(viewer, "owner") && <option value="owner">Owner</option>}
          </Select>
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
          <SubmitButton pendingText="Sending…">Send invitation</SubmitButton>
        </div>
      </form>
    </div>
  );
}
