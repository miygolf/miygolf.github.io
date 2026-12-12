"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { FormMessage } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/components/ui/use-form-action";
import { slugify } from "@/lib/forms";
import {
  addClosureAction, addFacilityAction, createLocationAction, saveHoursAction, updateFacilityAction, updateLocationAction,
} from "./actions";
import { FACILITY_TYPES, MY_STATES, WEEKDAYS, hhmm } from "./constants";
import type { LocationRow } from "./queries";

export function LocationForm({ base, location }: { base: string; location?: LocationRow }) {
  const editing = Boolean(location);
  const { state, run, val, on, err } = useFormAction(editing ? updateLocationAction : createLocationAction, {
    ...(location ?? {}),
    auto_booking_enabled: location ? location.auto_booking_enabled : true,
  });
  const [slugTouched, setSlugTouched] = useState(editing);
  const [slug, setSlug] = useState(location?.slug ?? "");

  return (
    <form action={run} className="space-y-5" noValidate>
      <input type="hidden" name="base" value={base} />
      {location && <input type="hidden" name="id" value={location.id} />}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Location name" htmlFor="name" error={err("name")}>
          <Input
            id="name"
            name="name"
            required
            defaultValue={val("name")}
            aria-invalid={!!err("name")}
            onChange={(e) => !slugTouched && setSlug(slugify(e.target.value))}
          />
        </Field>
        <Field label="Web address" htmlFor="slug" hint="Used in links. Lowercase letters, numbers, dashes." error={err("slug")}>
          <Input
            id="slug"
            name="slug"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
            aria-invalid={!!err("slug")}
          />
        </Field>
      </div>
      <Field label="Description" htmlFor="description" hint="Shown to students when they choose where to train.">
        <Textarea id="description" name="description" defaultValue={val("description")} rows={3} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Address" htmlFor="address_line1" error={err("address_line1")}>
          <Input id="address_line1" name="address_line1" defaultValue={val("address_line1")} aria-invalid={!!err("address_line1")} />
        </Field>
        <Field label="Address line 2 (optional)" htmlFor="address_line2">
          <Input id="address_line2" name="address_line2" defaultValue={val("address_line2")} />
        </Field>
        <Field label="Postcode" htmlFor="postcode" error={err("postcode")}>
          <Input id="postcode" name="postcode" inputMode="numeric" maxLength={5} defaultValue={val("postcode")} aria-invalid={!!err("postcode")} />
        </Field>
        <Field label="City" htmlFor="city" error={err("city")}>
          <Input id="city" name="city" defaultValue={val("city")} aria-invalid={!!err("city")} />
        </Field>
        <Field label="State" htmlFor="state" error={err("state")}>
          <Select id="state" name="state" defaultValue={val("state")} aria-invalid={!!err("state")}>
            <option value="">Choose…</option>
            {MY_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Phone (optional)" htmlFor="phone" error={err("phone")}>
          <Input id="phone" name="phone" type="tel" defaultValue={val("phone")} aria-invalid={!!err("phone")} />
        </Field>
        <Field label="WhatsApp (optional)" htmlFor="whatsapp" hint="Country code + number, e.g. 60123456789" error={err("whatsapp")}>
          <Input id="whatsapp" name="whatsapp" inputMode="numeric" defaultValue={val("whatsapp")} aria-invalid={!!err("whatsapp")} />
        </Field>
        <Field label="Email (optional)" htmlFor="email" error={err("email")}>
          <Input id="email" name="email" type="email" defaultValue={val("email")} aria-invalid={!!err("email")} />
        </Field>
        <Field label="Latitude (optional)" htmlFor="latitude" hint="For the map link, e.g. 3.0738" error={err("latitude")}>
          <Input id="latitude" name="latitude" inputMode="decimal" defaultValue={val("latitude")} />
        </Field>
        <Field label="Longitude (optional)" htmlFor="longitude" hint="e.g. 101.5183" error={err("longitude")}>
          <Input id="longitude" name="longitude" inputMode="decimal" defaultValue={val("longitude")} />
        </Field>
      </div>
      <div className="rounded-xl border border-mist bg-paper/60 p-4">
        <p className="text-sm font-semibold">Booking</p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field
            label="Lessons at the same time (optional)"
            htmlFor="max_concurrent_sessions"
            hint="How many lessons this location can run at once. Leave empty for no limit."
            error={err("max_concurrent_sessions")}
          >
            <Input
              id="max_concurrent_sessions"
              name="max_concurrent_sessions"
              type="number"
              min={1}
              defaultValue={val("max_concurrent_sessions")}
              aria-invalid={!!err("max_concurrent_sessions")}
            />
          </Field>
          <div className="sm:pt-7">
            <Checkbox
              name="auto_booking_enabled"
              defaultChecked={on("auto_booking_enabled")}
              label={
                <>
                  <span className="font-medium">Automatic booking</span>
                  <span className="block text-slate">Students can book open slots instantly. Off = every booking needs approval.</span>
                </>
              }
            />
          </div>
        </div>
      </div>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{editing ? "Save changes" : "Create location"}</SubmitButton>
      </div>
    </form>
  );
}

type Hours = { weekday: number; opens_at: string; closes_at: string }[];

export function HoursForm({ locationId, hours }: { locationId: string; hours: Hours }) {
  const initial: Record<string, string | boolean> = {};
  for (const { day } of WEEKDAYS) {
    const ranges = hours.filter((h) => h.weekday === day);
    initial[`d${day}_open`] = ranges.length > 0;
    ranges.slice(0, 2).forEach((r, i) => {
      initial[`d${day}_s${i + 1}`] = hhmm(r.opens_at);
      initial[`d${day}_e${i + 1}`] = hhmm(r.closes_at);
    });
  }
  const { state, run, val, on } = useFormAction(saveHoursAction, initial);
  const tooMany = WEEKDAYS.some(({ day }) => hours.filter((h) => h.weekday === day).length > 2);

  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="id" value={locationId} />
      <FormMessage state={state} />
      {tooMany && <p className="text-sm text-warning">Some days have more than two time ranges; only the first two are shown.</p>}
      <div className="divide-y divide-mist rounded-xl border border-mist">
        {WEEKDAYS.map(({ day, label, short }) => (
          <DayRow key={day} day={day} label={label} short={short} val={val} on={on} />
        ))}
      </div>
      <p className="text-xs text-slate">Tick the days the location is open. Use “Add break” for a midday closure.</p>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Save hours</SubmitButton>
      </div>
    </form>
  );
}

function DayRow({
  day, label, short, val, on,
}: { day: number; label: string; short: string; val: (k: string) => string; on: (k: string) => boolean }) {
  const [split, setSplit] = useState(Boolean(val(`d${day}_s2`) || val(`d${day}_e2`)));
  const range = (n: number) => (
    <div className="flex items-center gap-1.5">
      <Input
        aria-label={`${label} ${n === 1 ? "opens" : "reopens"}`}
        name={`d${day}_s${n}`}
        type="time"
        step={900}
        defaultValue={val(`d${day}_s${n}`)}
        className="h-9 w-[6.75rem] px-2 text-sm"
      />
      <span className="text-slate">–</span>
      <Input
        aria-label={`${label} ${n === 1 ? "closes" : "closes again"}`}
        name={`d${day}_e${n}`}
        type="time"
        step={900}
        defaultValue={val(`d${day}_e${n}`)}
        className="h-9 w-[6.75rem] px-2 text-sm"
      />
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
            + Add break
          </button>
        )}
      </div>
    </div>
  );
}

export function ClosureForm({ locationId }: { locationId: string }) {
  const { state, run, val, err } = useFormAction(addClosureAction);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="location_id" value={locationId} />
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
        <Field label="First day" htmlFor="starts_on" error={err("starts_on")}>
          <Input id="starts_on" name="starts_on" type="date" defaultValue={val("starts_on")} />
        </Field>
        <Field label="Last day" htmlFor="ends_on" error={err("ends_on")}>
          <Input id="ends_on" name="ends_on" type="date" defaultValue={val("ends_on")} />
        </Field>
        <Field label="Reason (optional)" htmlFor="reason">
          <Input id="reason" name="reason" placeholder="e.g. Hari Raya, course maintenance" defaultValue={val("reason")} />
        </Field>
        <SubmitButton variant="secondary" pendingText="Adding…">
          <Plus className="h-4 w-4" /> Add
        </SubmitButton>
      </div>
    </form>
  );
}

interface Facility {
  id: string;
  name: string;
  facility_type: string;
  capacity: number;
  is_bookable: boolean;
  is_active: boolean;
  notes: string | null;
}

export function FacilityForm({ locationId, facility, onDone }: { locationId: string; facility?: Facility; onDone?: () => void }) {
  const { state, run, val, on, err } = useFormAction(facility ? updateFacilityAction : addFacilityAction, {
    ...(facility ?? { facility_type: "driving_range_bay", capacity: 1, is_active: true }),
  });
  const id = facility?.id ?? "new";
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="location_id" value={locationId} />
      {facility && <input type="hidden" name="id" value={facility.id} />}
      {facility && <input type="hidden" name="is_active_present" value="1" />}
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1.5fr_1fr]">
        <Field label="Name" htmlFor={`f-name-${id}`} error={err("name")}>
          <Input id={`f-name-${id}`} name="name" placeholder="e.g. Bay 1" defaultValue={val("name")} />
        </Field>
        <Field label="Type" htmlFor={`f-type-${id}`}>
          <Select id={`f-type-${id}`} name="facility_type" defaultValue={val("facility_type")}>
            {FACILITY_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Capacity" htmlFor={`f-cap-${id}`} error={err("capacity")}>
          <Input id={`f-cap-${id}`} name="capacity" type="number" min={1} defaultValue={val("capacity")} />
        </Field>
      </div>
      <Field label="Notes (optional)" htmlFor={`f-notes-${id}`}>
        <Input id={`f-notes-${id}`} name="notes" defaultValue={val("notes")} />
      </Field>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Checkbox
            name="is_bookable"
            defaultChecked={on("is_bookable")}
            label="Exclusive — only one lesson can use it at a time (e.g. simulator bay)"
          />
          {facility && <Checkbox name="is_active" defaultChecked={on("is_active")} label="In use" />}
        </div>
        <div className="flex justify-end gap-2">
          {onDone && (
            <Button type="button" variant="ghost" onClick={onDone}>
              Close
            </Button>
          )}
          <SubmitButton variant={facility ? "primary" : "secondary"} pendingText="Saving…">
            {facility ? "Save facility" : <><Plus className="h-4 w-4" /> Add facility</>}
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}

export function FacilityEditor({ locationId, facility }: { locationId: string; facility: Facility }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Edit
      </Button>
    );
  }
  return (
    <div className="mt-3 w-full rounded-xl border border-mist bg-paper/60 p-4">
      <FacilityForm locationId={locationId} facility={facility} onDone={() => setOpen(false)} />
    </div>
  );
}
