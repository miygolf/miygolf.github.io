"use client";
import { useActionState } from "react";
import { CalendarCheck2, CalendarX2, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { checkBusyCalendarAction, removeBusyCalendarAction, saveBusyCalendarAction } from "./actions";

export type BusyStatus = {
  host: string;
  added_at: string;
  checked_at: string | null;
  synced_at: string | null;
  busy_upcoming: number;
  clashes: number;
  last_error: string | null;
};

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

const SERVICE: Record<string, string> = {
  "calendar.google.com": "Google Calendar",
  "outlook.live.com": "Outlook",
  "outlook.office365.com": "Outlook",
  "outlook.office.com": "Outlook",
};

/** The coach's own calendar: times they are busy there cannot be booked here. */
export function BusyCalendarCard({ status }: { status: BusyStatus | null }) {
  const [saved, save] = useActionState(saveBusyCalendarAction, null);
  const [checked, check] = useActionState(checkBusyCalendarAction, null);
  const result = checked ?? saved;

  if (status) {
    const service = SERVICE[status.host] ?? (status.host.endsWith("icloud.com") ? "iCloud" : status.host);
    return (
      <div className="space-y-3" data-testid="busy-calendar-on">
        {result?.ok && result.message && <Alert tone="success">{result.message}</Alert>}
        {result?.error && <Alert tone="danger">{result.error}</Alert>}
        <p className="flex items-start gap-2 text-sm">
          <CalendarCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            Connected to your {service}. When you are busy there, students cannot book you.{" "}
            <span className="text-slate" data-testid="busy-calendar-summary">
              {status.synced_at
                ? `${status.busy_upcoming} busy ${status.busy_upcoming === 1 ? "time" : "times"} coming up · last read ${fmt(status.synced_at)}.`
                : "Not read yet."}
              {status.synced_at && status.busy_upcoming === 0 && " Expected some? Tap Check now to see what was read."}
            </span>
          </span>
        </p>
        {status.last_error && (
          <Alert tone="warning" title="Your calendar could not be read last time">
            {status.last_error} Until it can, the busy times read before still block bookings.
          </Alert>
        )}
        {status.clashes > 0 && (
          <Alert tone="warning" title={`${status.clashes} booked ${status.clashes === 1 ? "lesson clashes" : "lessons clash"} with your calendar`}>
            These were booked before the busy time was added. Check <a className="underline" href="/coach/bookings">My bookings</a> and move or cancel
            what you cannot teach.
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <form action={check}>
            <SubmitButton size="sm" variant="secondary" pendingText="Reading…">
              <RefreshCw className="h-4 w-4" /> Check now
            </SubmitButton>
          </form>
          <ConfirmDialog
            trigger="Disconnect"
            triggerVariant="ghost"
            title="Disconnect your calendar?"
            description="Times you are busy in your own calendar will be open for booking again."
            confirmLabel="Disconnect"
            confirmVariant="danger"
            action={removeBusyCalendarAction}
          />
        </div>
        <p className="text-xs text-slate">
          Read every few minutes while people book, and again just before each booking is confirmed. Only start and end times are kept, never
          titles or guests. An entry marked <strong>Free</strong> in your calendar does not block. Your academy lessons are not counted twice.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="busy-calendar-off">
      {saved?.error && <Alert tone="danger">{saved.error}</Alert>}
      <p className="text-sm text-slate">
        Connect your own calendar so students cannot book you when you are busy elsewhere (another job, family, a round of golf). Only busy
        times are read — never titles, places or guests.
      </p>
      <form action={save} className="space-y-3">
        <Field
          label="Secret address in iCal format"
          htmlFor="busy-url"
          hint="Starts with https://calendar.google.com/calendar/ical/… (Outlook and iCloud links work too). Keep it private."
        >
          <Input id="busy-url" name="url" type="url" inputMode="url" autoComplete="off" spellCheck={false} required placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" />
        </Field>
        <SubmitButton pendingText="Reading your calendar…">
          <CalendarX2 className="h-4 w-4" /> Connect and block busy times
        </SubmitButton>
      </form>
      <details className="rounded-xl bg-paper p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Where do I find it in Google Calendar?</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate">
          <li>
            Open <strong>calendar.google.com</strong> in Chrome. On a phone, tap ⋮ → <strong>Desktop site</strong> first (the Calendar app does not show
            it).
          </li>
          <li>
            Tap the gear ⚙ → <strong>Settings</strong>. On the left, under <strong>Settings for my calendars</strong>, tap your own calendar (your name).
          </li>
          <li>
            Scroll to <strong>Integrate calendar</strong>. Copy <strong>Secret address in iCal format</strong> and paste it above.
          </li>
        </ol>
        <p className="mt-2 text-xs text-slate">
          Google warns not to share this address: the academy keeps it where no one can read it, and uses it only to see when you are busy. If you
          ever reset it in Google, paste the new one here.
        </p>
      </details>
    </div>
  );
}
