"use client";
import { useActionState, useState } from "react";
import { CalendarSync, Copy, ExternalLink } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { createCalendarFeedAction, deleteCalendarFeedAction } from "./actions";
import { BRAND } from "@/lib/brand";

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** Google Calendar's "Add calendar from URL" screen, pre-filled. */
const googleAdd = (url: string) => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(url.replace(/^https?:/, "webcal:"))}`;

export function CalendarFeedCard({ status }: { status: { created_at: string; last_fetched_at: string | null } | null }) {
  const [state, run] = useActionState(createCalendarFeedAction, null);
  const [copied, setCopied] = useState(false);

  if (state?.ok && state.url) {
    const url = state.url;
    return (
      <div className="space-y-4" data-testid="calendar-feed-new">
        <Alert tone="success" title="Your calendar link is ready">
          Copy it now. For your privacy the app does not show it again (you can always make a new one).
        </Alert>
        <div className="flex gap-2">
          <Input
            readOnly
            value={url}
            aria-label="Your calendar link"
            data-testid="calendar-feed-url"
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 text-sm"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            <Copy className="h-4 w-4" /> {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <a
          href={googleAdd(url)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-white"
        >
          <ExternalLink className="h-4 w-4" /> Add to Google Calendar
        </a>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate">
          <li>Tap <strong>Add to Google Calendar</strong>, then <strong>Add</strong>.</li>
          <li>
            On a phone, if Google opens without an Add button: in Chrome tap ⋮ → <strong>Desktop site</strong> and tap the button again. Or on a computer:
            Google Calendar → Other calendars <strong>+</strong> → <strong>From URL</strong> → paste the link.
          </li>
          <li>The calendar is called “{BRAND.short} lessons”. New, moved and cancelled lessons update by themselves, usually within a few hours (Google decides how often it checks).</li>
        </ol>
        <p className="text-xs text-slate">Keep the link private: anyone who has it can see your lesson times and students’ first names.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {state?.error && <Alert tone="danger">{state.error}</Alert>}
      {status ? (
        <>
          <p className="flex items-start gap-2 text-sm" data-testid="calendar-feed-on">
            <CalendarSync className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            <span>
              Calendar link on since {fmt(status.created_at)}.{" "}
              <span className="text-slate">
                {status.last_fetched_at ? `Last read by your calendar ${fmt(status.last_fetched_at)}.` : "Not read by a calendar yet."}
              </span>
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <ConfirmDialog
              trigger="Make a new link"
              title="Make a new calendar link?"
              description={`The old link stops working. Remove the old “${BRAND.short} lessons” calendar from Google Calendar and add the new link.`}
              confirmLabel="Make a new link"
              action={run}
            />
            <ConfirmDialog
              trigger="Turn off"
              triggerVariant="ghost"
              title="Turn off your calendar link?"
              description={`Your calendar stops getting lessons. You can also remove “${BRAND.short} lessons” from Google Calendar.`}
              confirmLabel="Turn off"
              confirmVariant="danger"
              action={deleteCalendarFeedAction}
            />
          </div>
        </>
      ) : (
        <form action={run} className="space-y-3">
          <p className="text-sm text-slate">
            Get a private link that shows your booked lessons in Google Calendar (or any calendar app). Add it once; lessons then appear by themselves.
          </p>
          <SubmitButton pendingText="Making the link…">
            <CalendarSync className="h-4 w-4" /> Create my calendar link
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
