"use client";
import { useActionState } from "react";
import { CalendarCheck2, Link2, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { checkTidyCalAction, removeTidyCalAction, saveTidyCalAction, saveTidyCalOptionsAction } from "./actions";

export type TidyCalStatus = {
  account_name: string | null;
  account_email: string | null;
  added_at: string;
  synced_at: string | null;
  last_error: string | null;
  location_id: string | null;
  programme_id: string | null;
  auto_complete: boolean;
  booking_types: { id: number; title: string; duration_minutes: number | null; disabled: boolean; counted: boolean }[];
  linked: number;
  needs_you: number;
};

export type TidyCalBooking = {
  tidycal_id: number;
  starts_at: string;
  contact_name: string | null;
  contact_email: string;
  cancelled: boolean;
  outcome: "linked" | "no_package" | "no_student" | "several_students" | "failed" | "cancelled_before";
  note: string | null;
  booking_status: string | null;
  student_name: string | null;
  package_name: string | null;
  lessons_left: number | null;
  lessons_total: number | null;
};

type Option = { id: string; name: string };

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(
    new Date(iso),
  );

/** One TidyCal booking and what became of it here. */
function Row({ b }: { b: TidyCalBooking }) {
  const who = b.student_name ?? b.contact_name ?? b.contact_email;
  let badge: { tone: "success" | "warning" | "danger" | "neutral"; text: string };
  let detail: string | null = null;
  if (b.cancelled) {
    badge = { tone: "neutral", text: "Cancelled" };
    if (b.outcome === "linked" && b.booking_status === "cancelled") detail = "Cancelled here too.";
  } else if (b.outcome === "linked") {
    const done = b.booking_status === "completed" || b.booking_status === "no_show";
    badge = { tone: "success", text: done ? "Lesson used" : "Lesson held" };
    if (b.package_name && b.lessons_left != null) detail = `${b.package_name}: ${b.lessons_left} of ${b.lessons_total} left`;
  } else if (b.outcome === "no_package") {
    badge = { tone: "warning", text: "No pack" };
    detail = "This student has no lessons left in a pack, so it counts as a single lesson.";
  } else if (b.outcome === "no_student") {
    badge = { tone: "warning", text: "No student found" };
    detail = `No student or parent here has the email ${b.contact_email}. Add it to their profile and it will be picked up.`;
  } else if (b.outcome === "several_students") {
    badge = { tone: "warning", text: "Which child?" };
    detail = `${b.contact_email} is a parent of more than one student. Book this lesson by hand for the right child.`;
  } else {
    badge = { tone: "danger", text: "Not booked" };
    detail = b.note;
  }
  return (
    <li className="flex items-start justify-between gap-3 py-2.5" data-testid="tidycal-row">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{who}</p>
        <p className="text-xs text-slate">{fmt(b.starts_at)}</p>
        {detail && <p className="mt-0.5 text-xs text-slate">{detail}</p>}
      </div>
      <Badge tone={badge.tone}>{badge.text}</Badge>
    </li>
  );
}

/** The coach's TidyCal: pack bookings there come off the student's pack here. */
export function TidyCalCard({
  ready,
  status,
  bookings,
  locations,
  programmes,
}: {
  ready: boolean;
  status: TidyCalStatus | null;
  bookings: TidyCalBooking[];
  locations: Option[];
  programmes: Option[];
}) {
  const [saved, save] = useActionState(saveTidyCalAction, null);
  const [optioned, saveOptions] = useActionState(saveTidyCalOptionsAction, null);
  const [checked, check] = useActionState(checkTidyCalAction, null);
  const result = checked ?? optioned ?? saved;

  if (!ready) {
    return (
      <Alert tone="info" title="Almost ready">
        This needs a one-time update to the academy database (the file supabase/migrations/20261217000100_tidycal_link.sql, run in Supabase →
        SQL Editor). After that you can connect TidyCal here.
      </Alert>
    );
  }

  if (status) {
    const pages = status.booking_types.filter((t) => !t.disabled || t.counted);
    const counted = status.booking_types.filter((t) => t.counted);
    return (
      <div className="space-y-4" data-testid="tidycal-on">
        {result?.ok && result.message && <Alert tone="success">{result.message}</Alert>}
        {result?.error && <Alert tone="danger">{result.error}</Alert>}
        <p className="flex items-start gap-2 text-sm">
          <CalendarCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            Connected to TidyCal{status.account_name ? ` as ${status.account_name}` : ""}.{" "}
            <span className="text-slate">
              {counted.length === 0
                ? "No booking page is ticked yet, so nothing is counted."
                : `Bookings on ${counted.map((t) => `“${t.title}”`).join(", ")} come off the student's pack.`}{" "}
              {status.synced_at ? `Last read ${fmt(status.synced_at)}.` : "Not read yet."}
            </span>
          </span>
        </p>
        {status.last_error && (
          <Alert tone="warning" title="TidyCal could not be read last time">
            {status.last_error}
          </Alert>
        )}
        {status.needs_you > 0 && (
          <Alert tone="warning" title={`${status.needs_you} TidyCal ${status.needs_you === 1 ? "booking needs" : "bookings need"} you`}>
            See the list below: usually a booker&apos;s email that no student here has yet.
          </Alert>
        )}

        <form action={saveOptions} className="space-y-4 rounded-xl bg-paper p-4">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Which TidyCal pages are pack lessons?</legend>
            {pages.length === 0 ? (
              <p className="text-sm text-slate">No booking pages found on this TidyCal account.</p>
            ) : (
              <div className="space-y-2">
                {pages.map((t) => (
                  <Checkbox
                    key={t.id}
                    name="booking_type_ids"
                    value={String(t.id)}
                    defaultChecked={t.counted}
                    label={
                      <>
                        {t.title}
                        {t.duration_minutes ? <span className="text-slate"> · {t.duration_minutes} min</span> : null}
                        {t.disabled ? <span className="text-slate"> · turned off on TidyCal</span> : null}
                      </>
                    }
                  />
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-slate">Pages not ticked (for example a pay-per-lesson page) are left alone.</p>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Location" htmlFor="tc-location">
              <Select id="tc-location" name="location_id" defaultValue={status.location_id ?? ""} required>
                <option value="" disabled>
                  Choose…
                </option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Book them as" htmlFor="tc-programme">
              <Select id="tc-programme" name="programme_id" defaultValue={status.programme_id ?? ""} required>
                <option value="" disabled>
                  Choose…
                </option>
                {programmes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Checkbox
            name="auto_complete"
            value="1"
            defaultChecked={status.auto_complete}
            label="Mark the lesson Present an hour after it ends, if I have not marked it (this takes the lesson off the pack)"
          />
          <SubmitButton size="sm" pendingText="Saving…">
            Save
          </SubmitButton>
        </form>

        {bookings.length > 0 && (
          <section aria-labelledby="tc-recent">
            <h3 id="tc-recent" className="text-sm font-semibold">
              Pack bookings from TidyCal
            </h3>
            <ul className="divide-y divide-mist" data-testid="tidycal-list">
              {bookings.map((b) => (
                <Row key={b.tidycal_id} b={b} />
              ))}
            </ul>
          </section>
        )}

        <div className="flex flex-wrap gap-2">
          <form action={check}>
            <SubmitButton size="sm" variant="secondary" pendingText="Reading TidyCal…">
              <RefreshCw className="h-4 w-4" /> Check now
            </SubmitButton>
          </form>
          <ConfirmDialog
            trigger="Disconnect"
            triggerVariant="ghost"
            title="Disconnect TidyCal?"
            description="New TidyCal bookings will no longer come off packs here. Lessons already brought in stay as they are."
            confirmLabel="Disconnect"
            confirmVariant="danger"
            action={removeTidyCalAction}
          />
        </div>
        <p className="text-xs text-slate">
          Read every few minutes while the app is in use, and once a day. A booking holds one lesson of the student&apos;s pack straight away;
          the lesson is used once it has been taught. Cancelled on TidyCal → cancelled here (inside the cancellation window it counts as a late
          cancellation). Students are found by the email they book with. Only bookings made for lessons from {fmt(status.added_at)} on are read.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="tidycal-off">
      {saved?.error && <Alert tone="danger">{saved.error}</Alert>}
      <p className="text-sm text-slate">
        Clients who book on your TidyCal page? Connect it, and each booking on your pack page takes one lesson off that client&apos;s pack here.
        No more counting by hand.
      </p>
      <form action={save} className="space-y-3">
        <Field label="TidyCal API key" htmlFor="tc-key" hint="A long code from TidyCal. Keep it private: only the server uses it.">
          <Input id="tc-key" name="api_key" type="password" autoComplete="off" spellCheck={false} required placeholder="Paste the key" />
        </Field>
        <SubmitButton pendingText="Reading TidyCal…">
          <Link2 className="h-4 w-4" /> Connect TidyCal
        </SubmitButton>
      </form>
      <details className="rounded-xl bg-paper p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Where do I find the API key?</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate">
          <li>
            Sign in at <strong>tidycal.com</strong>.
          </li>
          <li>
            Open <strong>Integrations</strong> and choose <strong>API</strong>.
          </li>
          <li>
            Make a new <strong>personal access token</strong>, copy it and paste it above.
          </li>
        </ol>
        <p className="mt-2 text-xs text-slate">The academy keeps the key where no one can read it, and only uses it to read your bookings.</p>
      </details>
    </div>
  );
}
