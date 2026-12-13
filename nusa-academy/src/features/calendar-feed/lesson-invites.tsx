"use client";
import { useActionState } from "react";
import { CalendarCheck2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { setMyCalendarInvitesAction } from "./actions";

/** Students and parents: every booked, moved or cancelled lesson goes into their own calendar by email. */
export function LessonInvitesCard({ on, email, emailReady, sameAsSender }: { on: boolean; email: string; emailReady: boolean; sameAsSender: boolean }) {
  const [state, run] = useActionState(setMyCalendarInvitesAction, null);

  if (!emailReady) return <p className="text-sm text-slate">Email is not set up yet. Use “Add to calendar” next to each lesson in Bookings.</p>;
  if (sameAsSender)
    return (
      <Alert tone="info">
        Your login email ({email}) is the academy’s own mailbox, and Google does not add invitations from yourself. Use “Add to calendar” next to
        each lesson in Bookings.
      </Alert>
    );

  return (
    <div className="space-y-3" data-testid="lesson-invites">
      {state?.error && <Alert tone="danger">{state.error}</Alert>}
      {state?.ok && state.message && <Alert tone="success">{state.message}</Alert>}
      {on ? (
        <p className="flex items-start gap-2 text-sm" data-testid="lesson-invites-on">
          <CalendarCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            On. Each lesson you book is emailed to <strong>{email}</strong> as a calendar invitation, and Gmail puts it in Google Calendar by
            itself. Moved lessons move, cancelled ones disappear. Your phone reminds you like any other event.
          </span>
        </p>
      ) : (
        <p className="text-sm text-slate" data-testid="lesson-invites-off">
          Off. Turn on to get each booked, moved or cancelled lesson in your own calendar (sent to <strong className="text-ink">{email}</strong>).
        </p>
      )}
      <form action={run}>
        <input type="hidden" name="on" value={on ? "0" : "1"} />
        <SubmitButton variant={on ? "secondary" : "primary"} pendingText={on ? "Turning off…" : "Turning on…"}>
          {on ? "Turn off" : "Turn on lessons in my calendar"}
        </SubmitButton>
      </form>
      <p className="text-xs text-slate">
        Not appearing in Google Calendar? Settings → <strong>Event settings</strong> → <strong>Add invitations to my calendar</strong> → choose
        “From everyone”.
      </p>
    </div>
  );
}
