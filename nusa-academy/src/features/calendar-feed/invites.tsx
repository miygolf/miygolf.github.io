"use client";
import { useActionState } from "react";
import { MailCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { setCalendarInvitesAction } from "./actions";

/** Instant updates: an email invitation per lesson change, which Gmail adds to Google Calendar. */
export function CalendarInvitesCard({
  on,
  email,
  emailReady,
  sameAsSender,
}: {
  on: boolean;
  email: string;
  emailReady: boolean;
  sameAsSender: boolean;
}) {
  const [state, run] = useActionState(setCalendarInvitesAction, null);

  if (!emailReady)
    return <p className="text-sm text-slate">Email is not set up on the server yet, so invitations cannot be sent. Use the calendar link below.</p>;
  if (sameAsSender)
    return (
      <Alert tone="info">
        Your login email ({email}) goes to the same mailbox the academy sends from, and Google does not add invitations from yourself. Use the calendar link below, or sign in with your own email.
      </Alert>
    );

  return (
    <div className="space-y-3" data-testid="calendar-invites">
      {state?.error && <Alert tone="danger">{state.error}</Alert>}
      {state?.ok && state.message && <Alert tone="success">{state.message}</Alert>}
      {on ? (
        <p className="flex items-start gap-2 text-sm" data-testid="calendar-invites-on">
          <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            On. Each new, moved or cancelled lesson is emailed to <strong>{email}</strong> as a calendar invitation, and Gmail updates Google
            Calendar by itself, usually within a minute.
          </span>
        </p>
      ) : (
        <p className="text-sm text-slate">
          Each new, moved or cancelled lesson is emailed to <strong className="text-ink">{email}</strong> as a calendar invitation. Gmail
          puts it in Google Calendar by itself, usually within a minute. Lessons already booked in the next 30 days are sent when you turn
          this on.
        </p>
      )}
      <form action={run}>
        <input type="hidden" name="on" value={on ? "0" : "1"} />
        <SubmitButton variant={on ? "secondary" : "primary"} pendingText={on ? "Turning off…" : "Turning on…"}>
          {on ? "Turn off email invitations" : "Turn on email invitations"}
        </SubmitButton>
      </form>
      <p className="text-xs text-slate">
        Not appearing? In Google Calendar → Settings → <strong>Event settings</strong> → <strong>Add invitations to my calendar</strong>,
        choose “From everyone” (or add the academy’s email to your contacts). If you also added the calendar link below, turn the link off
        so lessons do not show twice.
      </p>
    </div>
  );
}
