"use client";
import { useActionState, useMemo, useRef, useState, type ReactNode } from "react";
import { FormMessage } from "@/components/ui/alert";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import type { ActionState } from "@/lib/errors";
import { WEEKDAYS, hhmm } from "@/features/locations/constants";
import { TermsTick } from "@/features/terms/tick";
import {
  addTimeOffAction,
  bookSlotAction,
  saveAvailabilityAction,
  staffBookAction,
  staffRescheduleAction,
} from "./actions";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * A button that opens a dialog asking for a reason (required or optional),
 * then runs the action. Shows the outcome under the button.
 */
export function ReasonAction({
  trigger,
  triggerVariant = "secondary",
  triggerSize = "sm",
  title,
  description,
  label = "Reason",
  placeholder,
  required = false,
  confirmLabel = "Confirm",
  confirmVariant = "primary",
  action,
  hidden,
}: {
  trigger: ReactNode;
  triggerVariant?: ButtonVariant;
  triggerSize?: ButtonSize;
  title: string;
  description?: ReactNode;
  label?: string;
  placeholder?: string;
  required?: boolean;
  confirmLabel?: string;
  confirmVariant?: ButtonVariant;
  action: Action;
  hidden: Record<string, string>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, run] = useActionState(action, null);
  const id = `reason-${Object.values(hidden).join("-")}`;
  return (
    <div>
      <Button type="button" size={triggerSize} variant={triggerVariant} onClick={() => ref.current?.showModal()}>
        {trigger}
      </Button>
      {state?.error && (
        <p className="mt-1.5 text-sm text-danger" role="alert">
          {state.error}
        </p>
      )}
      {state?.ok && state.message && (
        <p className="mt-1.5 text-sm text-success" role="status">
          {state.message}
        </p>
      )}
      <dialog
        ref={ref}
        className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-mist bg-white p-0 shadow-[var(--shadow-pop)] backdrop:bg-ink/40 backdrop:backdrop-blur-sm"
        onClick={(e) => e.target === ref.current && ref.current?.close()}
      >
        <form action={run} onSubmit={() => ref.current?.close()} className="p-6">
          {Object.entries(hidden).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {description && <div className="mt-2 text-sm text-slate">{description}</div>}
          <Field label={required ? label : `${label} (optional)`} htmlFor={id} className="mt-4">
            <Textarea id={id} name="reason" required={required} minLength={required ? 3 : undefined} maxLength={500} placeholder={placeholder} />
          </Field>
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => ref.current?.close()}>
              Back
            </Button>
            <Button type="submit" variant={confirmVariant}>
              {confirmLabel}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Weekly availability for one coach at one location
// -----------------------------------------------------------------------------
export type AvailabilityRow = { weekday: number; start_time: string; end_time: string };

export function AvailabilityForm({ coachId, locationId, rows }: { coachId: string; locationId: string; rows: AvailabilityRow[] }) {
  const initial: Record<string, string | boolean> = {};
  for (const { day } of WEEKDAYS) {
    const ranges = rows.filter((r) => r.weekday === day).sort((a, b) => a.start_time.localeCompare(b.start_time));
    initial[`d${day}_open`] = ranges.length > 0;
    ranges.slice(0, 2).forEach((r, i) => {
      initial[`d${day}_s${i + 1}`] = hhmm(r.start_time);
      initial[`d${day}_e${i + 1}`] = hhmm(r.end_time);
    });
  }
  const { state, run, val, on } = useFormAction(saveAvailabilityAction, initial);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="coach_id" value={coachId} />
      <input type="hidden" name="location_id" value={locationId} />
      <FormMessage state={state} />
      <div className="divide-y divide-mist rounded-xl border border-mist">
        {WEEKDAYS.map(({ day, label, short }) => (
          <DayRow key={day} day={day} label={label} short={short} val={val} on={on} />
        ))}
      </div>
      <p className="text-xs text-slate">
        Tick the days you teach here. Students can only book inside these times, the location&apos;s opening hours and the booking
        notice set by the academy.
      </p>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Save availability</SubmitButton>
      </div>
    </form>
  );
}

function DayRow({
  day, label, short, val, on,
}: { day: number; label: string; short: string; val: (k: string) => string; on: (k: string) => boolean }) {
  const [split, setSplit] = useState(Boolean(val(`d${day}_s2`) || val(`d${day}_e2`)));
  const range = (n: number) => (
    // Inline width: cn() does not merge classes, so a width class would lose to the field's w-full.
    <div className="flex items-center gap-1.5">
      <Input aria-label={`${label} from`} name={`d${day}_s${n}`} type="time" step={900} defaultValue={val(`d${day}_s${n}`)} className="h-9 px-2 text-sm" style={{ width: "6.75rem" }} />
      <span className="text-slate">–</span>
      <Input aria-label={`${label} until`} name={`d${day}_e${n}`} type="time" step={900} defaultValue={val(`d${day}_e${n}`)} className="h-9 px-2 text-sm" style={{ width: "6.75rem" }} />
    </div>
  );
  return (
    <div className="grid grid-cols-[4.5rem_1fr] items-start gap-3 px-3 py-2.5 sm:grid-cols-[8rem_1fr]">
      <Checkbox
        className="pt-2"
        name={`d${day}_open`}
        defaultChecked={on(`d${day}_open`)}
        label={
          <span className="font-medium">
            <span className="sm:hidden">{short}</span>
            <span className="hidden sm:inline">{label}</span>
          </span>
        }
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {range(1)}
        {split ? (
          range(2)
        ) : (
          <button type="button" className="text-xs font-medium text-slate underline-offset-2 hover:text-ink hover:underline" onClick={() => setSplit(true)}>
            + Add second block
          </button>
        )}
      </div>
    </div>
  );
}

export function TimeOffForm({ coachId, today }: { coachId: string; today: string }) {
  const { state, run, val } = useFormAction(addTimeOffAction);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="coach_id" value={coachId} />
      <FormMessage state={state} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="From" htmlFor="to_start_date">
          <Input id="to_start_date" name="start_date" type="date" min={today} required defaultValue={val("start_date")} />
        </Field>
        <Field label="Time" htmlFor="to_start_time">
          <Input id="to_start_time" name="start_time" type="time" step={900} defaultValue={val("start_time") || "00:00"} />
        </Field>
        <Field label="Until" htmlFor="to_end_date">
          <Input id="to_end_date" name="end_date" type="date" min={today} required defaultValue={val("end_date")} />
        </Field>
        <Field label="Time" htmlFor="to_end_time">
          <Input id="to_end_time" name="end_time" type="time" step={900} defaultValue={val("end_time") || "23:59"} />
        </Field>
      </div>
      <Field label="Reason (optional, staff only)" htmlFor="to_reason">
        <Input id="to_reason" name="reason" maxLength={200} defaultValue={val("reason")} placeholder="e.g. Tournament, leave" />
      </Field>
      <div className="flex justify-end">
        <SubmitButton variant="secondary" pendingText="Adding…">
          Add time off
        </SubmitButton>
      </div>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Confirm a chosen slot (student / guardian), or a new time for a reschedule
// -----------------------------------------------------------------------------
export function ConfirmSlotForm({
  hidden,
  mode,
  showNote,
  terms,
}: {
  hidden: Record<string, string>;
  mode: "automatic" | "request";
  showNote: boolean;
  /** The current terms to agree to (new bookings; not when moving a lesson). */
  terms?: { id: string; version: number; feePercent: number };
}) {
  const { state, run, val } = useFormAction(bookSlotAction);
  return (
    <form action={run} className="space-y-4">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <FormMessage state={state} />
      {showNote && (
        <Field label="Note for the coach (optional)" htmlFor="note" hint="e.g. what you want to work on">
          <Textarea id="note" name="note" maxLength={1000} defaultValue={val("note")} />
        </Field>
      )}
      {terms && <TermsTick terms={terms} feePercent={terms.feePercent} />}
      <SubmitButton size="lg" className="w-full sm:w-auto" pendingText="Booking…">
        {mode === "automatic" ? "Confirm booking" : "Send request"}
      </SubmitButton>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Staff: new booking (confirmed at once)
// -----------------------------------------------------------------------------
type Opt = { id: string; name: string };
export type StaffBookingOptions = {
  students: (Opt & { is_junior: boolean })[];
  locations: Opt[];
  programmes: (Opt & { audience: string; minutes: number; locationIds: string[] })[];
  coaches: (Opt & { locationIds: string[] })[];
};

export function StaffBookingForm({ options, done, initial }: { options: StaffBookingOptions; done: string; initial: Record<string, string> }) {
  const { state, run, val, err } = useFormAction(staffBookAction, initial);
  const [location, setLocation] = useState(val("location_id"));
  const [student, setStudent] = useState(val("student_id"));
  const junior = options.students.find((s) => s.id === student)?.is_junior;
  const programmes = useMemo(
    () =>
      options.programmes.filter(
        (p) =>
          (!location || p.locationIds.includes(location)) &&
          (junior === undefined || p.audience === "all" || (p.audience === "junior") === junior),
      ),
    [options.programmes, location, junior],
  );
  const coaches = useMemo(() => options.coaches.filter((c) => !location || c.locationIds.includes(location)), [options.coaches, location]);

  return (
    <form action={run} className="space-y-4">
      <input type="hidden" name="done" value={done} />
      <FormMessage state={state} />
      <Field label="Student" htmlFor="student_id" error={err("student_id")}>
        <Select id="student_id" name="student_id" required defaultValue={val("student_id")} onChange={(e) => setStudent(e.target.value)}>
          <option value="">Choose a student…</option>
          {options.students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.is_junior ? " (junior)" : ""}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Location" htmlFor="location_id" error={err("location_id")}>
          <Select id="location_id" name="location_id" required defaultValue={val("location_id")} onChange={(e) => setLocation(e.target.value)}>
            <option value="">Choose a location…</option>
            {options.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Coach" htmlFor="coach_id" error={err("coach_id")} hint={location && coaches.length === 0 ? "No coach works at this location yet." : undefined}>
          <Select id="coach_id" name="coach_id" required defaultValue={val("coach_id")} key={`c-${location}`}>
            <option value="">Choose a coach…</option>
            {coaches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Programme" htmlFor="programme_id" error={err("programme_id")} hint={location && programmes.length === 0 ? "No programme for this student is offered at this location." : undefined}>
        <Select id="programme_id" name="programme_id" required defaultValue={val("programme_id")} key={`p-${location}-${student}`}>
          <option value="">Choose a programme…</option>
          {programmes.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.minutes} min
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label="Date" htmlFor="date" error={err("date")}>
          <Input id="date" name="date" type="date" required defaultValue={val("date")} />
        </Field>
        <Field label="Start time" htmlFor="time" error={err("time")}>
          <Input id="time" name="time" type="time" step={900} required defaultValue={val("time")} />
        </Field>
        <Field label="Length (min)" htmlFor="minutes" error={err("minutes")} hint="Blank = programme length" className="col-span-2 sm:col-span-1">
          <Input id="minutes" name="minutes" type="number" inputMode="numeric" min={15} max={480} step={15} defaultValue={val("minutes")} />
        </Field>
      </div>
      <Field label="Note (optional)" htmlFor="note" error={err("note")}>
        <Textarea id="note" name="note" maxLength={1000} defaultValue={val("note")} />
      </Field>
      <p className="text-xs text-slate">
        Staff bookings are confirmed at once and may be outside the coach&apos;s published hours. Opening hours, closures, time off,
        location capacity and double-booking are still checked.
      </p>
      <div className="flex justify-end">
        <SubmitButton pendingText="Booking…">Book lesson</SubmitButton>
      </div>
    </form>
  );
}

/** Staff: move one booking to a new date and time. */
export function StaffMoveForm({ bookingId, date, time }: { bookingId: string; date: string; time: string }) {
  const [state, run] = useActionState(staffRescheduleAction, null);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <div>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
          Move
        </Button>
        {state?.ok && <p className="mt-1 text-sm text-success" role="status">{state.message}</p>}
      </div>
    );
  }
  return (
    <form action={run} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="booking_id" value={bookingId} />
      <Input aria-label="New date" name="date" type="date" defaultValue={date} required className="h-9 w-auto px-2 text-sm" />
      <Input aria-label="New time" name="time" type="time" step={900} defaultValue={time} required className="h-9 w-auto px-2 text-sm" />
      <SubmitButton size="sm" pendingText="Moving…">
        Move
      </SubmitButton>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
        Close
      </Button>
      {state?.error && <p className="basis-full text-sm text-danger" role="alert">{state.error}</p>}
      {state?.ok && <p className="basis-full text-sm text-success" role="status">{state.message}</p>}
    </form>
  );
}
