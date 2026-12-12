"use client";
import { useActionState, useEffect, useId, useRef } from "react";
import { FormMessage } from "@/components/ui/alert";
import type { ButtonVariant } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import type { ActionState } from "@/lib/errors";
import {
  markReadAction,
  processNowAction,
  retryDeliveryAction,
  runDailyJobsAction,
  savePreferencesAction,
  sendAnnouncementAction,
  testEmailAction,
} from "./actions";
import { AUDIENCES } from "./constants";

/** One-click button that runs a server action and shows its result underneath. */
function ActionButton({
  action,
  label,
  pendingText,
  hidden,
  variant = "secondary",
  testId,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  label: string;
  pendingText?: string;
  hidden?: Record<string, string>;
  variant?: ButtonVariant;
  testId?: string;
}) {
  const [state, run] = useActionState(action, null);
  return (
    <form action={run} className="space-y-1.5">
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <SubmitButton size="sm" variant={variant} pendingText={pendingText} data-testid={testId}>
        {label}
      </SubmitButton>
      {state && (
        <p className={state.ok ? "text-sm text-success" : "text-sm text-danger"} role={state.ok ? "status" : "alert"}>
          {state.ok ? state.message : state.error}
        </p>
      )}
    </form>
  );
}

export const MarkAllRead = () => <ActionButton action={markReadAction} label="Mark all as read" pendingText="Saving…" testId="mark-all" />;
export const ProcessNow = () => <ActionButton action={processNowAction} label="Send waiting messages now" pendingText="Sending…" testId="process-now" />;
export const RunDailyJobs = () => <ActionButton action={runDailyJobsAction} label="Run daily reminders now" pendingText="Running…" testId="run-daily" />;
export const TestEmail = () => <ActionButton action={testEmailAction} label="Send me a test email" pendingText="Sending…" testId="test-email" />;
export const RetryDelivery = ({ id }: { id: string }) => (
  <ActionButton action={retryDeliveryAction} label="Retry" pendingText="…" hidden={{ id }} variant="ghost" />
);

export function PreferencesForm({
  initial,
  whatsappOffered,
  hasPhone,
}: {
  initial: { notify_email: boolean; notify_whatsapp: boolean };
  whatsappOffered: boolean;
  hasPhone: boolean;
}) {
  const { state, run, on } = useFormAction(savePreferencesAction, initial);
  return (
    <form action={run} className="space-y-4">
      <FormMessage state={state} />
      <p className="text-sm text-slate">Every notification appears under the bell. Choose where else you want a copy.</p>
      <Checkbox name="notify_email" defaultChecked={on("notify_email")} label="Email me a copy" />
      {whatsappOffered ? (
        <Checkbox
          name="notify_whatsapp"
          defaultChecked={on("notify_whatsapp")}
          label={
            <>
              Send me a WhatsApp message
              {!hasPhone && <span className="block text-xs text-slate">Add your mobile number in Profile first.</span>}
            </>
          }
        />
      ) : (
        <p className="text-xs text-slate">WhatsApp messages are not offered by the academy yet.</p>
      )}
      <SubmitButton size="sm" pendingText="Saving…">
        Save choices
      </SubmitButton>
    </form>
  );
}

export function AnnouncementForm({ locations }: { locations: { id: string; name: string }[] }) {
  const u = useId();
  const f = (k: string) => `${u}-${k}`;
  const { state, run, val, on, err } = useFormAction(sendAnnouncementAction, { audience: "everyone", send_external: true });
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={run} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label="Title" htmlFor={f("title")} error={err("title")} className="sm:col-span-2">
        <Input id={f("title")} name="title" defaultValue={val("title")} maxLength={160} required />
      </Field>
      <Field label="Message" htmlFor={f("body")} error={err("body")} className="sm:col-span-2" hint="Up to 1,000 characters.">
        <Textarea id={f("body")} name="body" rows={4} defaultValue={val("body")} maxLength={1000} required />
      </Field>
      <Field label="Send to" htmlFor={f("audience")} error={err("audience")}>
        <Select id={f("audience")} name="audience" defaultValue={val("audience")}>
          {AUDIENCES.map((a) => (
            <option key={a.key} value={a.key}>
              {a.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Location" htmlFor={f("location_id")} hint="Students by home location, parents of those students, coaches who work there. Staff always get it.">
        <Select id={f("location_id")} name="location_id" defaultValue={val("location_id")}>
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Link (optional)" htmlFor={f("link")} error={err("link")} hint="A page in the app, e.g. /student/book" className="sm:col-span-2">
        <Input id={f("link")} name="link" defaultValue={val("link")} placeholder="/student/book" />
      </Field>
      <Checkbox name="send_external" defaultChecked={on("send_external")} label="Also send by email, WhatsApp and phone notification (to people who allow it)" className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <SubmitButton pendingText="Sending…">Send announcement</SubmitButton>
      </div>
    </form>
  );
}
