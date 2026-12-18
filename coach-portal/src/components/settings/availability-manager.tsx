"use client";
import { useState } from "react";
import { Ban, CalendarPlus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { addAvailability, addException, removeAvailability, removeException } from "@/lib/settings/actions";
import { WEEKDAYS } from "@/lib/settings/schemas";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";

export interface RuleView { id: string; locationId: string; locationName: string; weekday: number; start: string; end: string; mode: "instant" | "approval" }
export interface ExceptionView { id: string; kind: "blocked" | "extra"; locationName: string | null; label: string; reason: string | null }
interface Loc { id: string; name: string }

const MODE_LABEL = { instant: "Instant", approval: "Needs approval" } as const;

export function AvailabilityManager({ rules, locations, defaultMode }: { rules: RuleView[]; locations: Loc[]; defaultMode: "instant" | "approval" }) {
  const add = useAction();
  const del = useAction();
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const order = [1, 2, 3, 4, 5, 6, 0];

  return (
    <div className="space-y-6">
      {rules.length === 0 ? (
        <p className="text-sm text-muted-foreground">No weekly hours yet. Clients will see no available times until you add some.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {order.flatMap((d) => rules.filter((r) => r.weekday === d)).map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{WEEKDAYS[r.weekday]} · {r.start}–{r.end}</p>
                <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{r.locationName}<Badge variant={r.mode === "instant" ? "success" : "warning"}>{MODE_LABEL[r.mode]}</Badge></p>
              </div>
              <ConfirmDialog
                trigger={<Button size="sm" variant="ghost" aria-label={`Remove ${WEEKDAYS[r.weekday]} ${r.start}`} disabled={del.pending}><Trash2 aria-hidden /></Button>}
                title="Remove these hours?" description="Lessons that are already booked are not affected." confirmLabel="Remove" destructive pending={del.pending}
                onConfirm={() => new Promise<void>((resolve) => { del.run(() => removeAvailability(r.id)); resolve(); })}
              />
            </li>
          ))}
        </ul>
      )}

      <form
        className="space-y-4 rounded-lg border bg-background p-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          add.run(() => addAvailability({ locationId: String(f.get("locationId")), weekdays: days, startTime: String(f.get("startTime")), endTime: String(f.get("endTime")), bookingMode: String(f.get("bookingMode")) as "instant" | "approval" }));
        }}
      >
        <p className="font-medium">Add weekly hours</p>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Days</legend>
          <div className="flex flex-wrap gap-2">
            {order.map((d) => {
              const on = days.includes(d);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])}
                  className={cn("h-10 min-w-12 rounded-lg border px-3 text-sm font-medium", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
                  {WEEKDAYS[d]?.slice(0, 3)}
                </button>
              );
            })}
          </div>
          {add.fieldErrors.weekdays && <p role="alert" className="mt-1 text-xs font-medium text-destructive">{add.fieldErrors.weekdays}</p>}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="av-loc" label="Location" error={add.fieldErrors.locationId}>
            <Select id="av-loc" name="locationId" defaultValue={locations[0]?.id}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
          </Field>
          <Field id="av-mode" label="How clients book">
            <Select id="av-mode" name="bookingMode" defaultValue={defaultMode}><option value="approval">Needs my approval</option><option value="instant">Instant booking</option></Select>
          </Field>
          <Field id="av-start" label="From" error={add.fieldErrors.startTime}><Input id="av-start" name="startTime" type="time" defaultValue="09:00" /></Field>
          <Field id="av-end" label="Until" error={add.fieldErrors.endTime}><Input id="av-end" name="endTime" type="time" defaultValue="17:00" /></Field>
        </div>
        <p className="text-xs text-muted-foreground">Times are Malaysia time. Slots are cut from this window using the lesson length and buffer.</p>
        <Button type="submit" size="sm" loading={add.pending} disabled={!add.ready || locations.length === 0}>Add hours</Button>
        {locations.length === 0 && <p className="text-xs text-muted-foreground">Add a location first.</p>}
      </form>
    </div>
  );
}

export function ExceptionsManager({ items, locations }: { items: ExceptionView[]; locations: Loc[] }) {
  const add = useAction();
  const del = useAction();
  const [kind, setKind] = useState<"blocked" | "extra">("blocked");
  const [allDay, setAllDay] = useState(true);

  return (
    <div className="space-y-6">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing blocked or added. Use this for holidays, tournaments or an extra session.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((x) => (
            <li key={x.id} className="flex items-center gap-3 px-4 py-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">{x.kind === "blocked" ? <Ban className="size-4" aria-hidden /> : <CalendarPlus className="size-4" aria-hidden />}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{x.kind === "blocked" ? "Blocked" : "Extra time"} · {x.label}</p>
                <p className="truncate text-sm text-muted-foreground">{x.locationName ?? "All locations"}{x.reason ? ` · ${x.reason}` : ""}</p>
              </div>
              <ConfirmDialog
                trigger={<Button size="sm" variant="ghost" aria-label="Remove" disabled={del.pending}><Trash2 aria-hidden /></Button>}
                title="Remove this entry?" description={x.kind === "blocked" ? "The time becomes bookable again if it falls inside your weekly hours." : "Clients will no longer see this extra time."} confirmLabel="Remove" destructive pending={del.pending}
                onConfirm={() => new Promise<void>((resolve) => { del.run(() => removeException(x.id)); resolve(); })}
              />
            </li>
          ))}
        </ul>
      )}

      <form
        className="space-y-4 rounded-lg border bg-background p-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const g = (k: string) => String(f.get(k) ?? "");
          add.run(() => addException({ kind, locationId: g("locationId"), startDate: g("startDate"), endDate: g("endDate") || g("startDate"), allDay, startTime: g("startTime"), endTime: g("endTime"), bookingMode: (g("bookingMode") || "approval") as "instant" | "approval", reason: g("reason") }));
        }}
      >
        <p className="font-medium">Block time or add extra time</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="ex-kind" label="Type">
            <Select id="ex-kind" value={kind} onChange={(e) => { const k = e.target.value as "blocked" | "extra"; setKind(k); if (k === "extra") setAllDay(false); }}>
              <option value="blocked">Block time off</option><option value="extra">Add extra bookable time</option>
            </Select>
          </Field>
          <Field id="ex-loc" label={kind === "blocked" ? "Location" : "Where"} error={add.fieldErrors.locationId}>
            <Select id="ex-loc" name="locationId" defaultValue="">{kind === "blocked" && <option value="">All locations</option>}{kind === "extra" && <option value="" disabled>Choose…</option>}{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
          </Field>
          <Field id="ex-start" label="From date" error={add.fieldErrors.startDate}><Input id="ex-start" name="startDate" type="date" /></Field>
          <Field id="ex-end" label="Until date" error={add.fieldErrors.endDate} hint="Leave empty for one day."><Input id="ex-end" name="endDate" type="date" /></Field>
        </div>
        {kind === "blocked" && (
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Whole day(s)</label>
        )}
        {!allDay && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="ex-t0" label="From" error={add.fieldErrors.startTime}><Input id="ex-t0" name="startTime" type="time" defaultValue="09:00" /></Field>
            <Field id="ex-t1" label="Until" error={add.fieldErrors.endTime}><Input id="ex-t1" name="endTime" type="time" defaultValue="17:00" /></Field>
          </div>
        )}
        {kind === "extra" && (
          <Field id="ex-mode" label="How clients book"><Select id="ex-mode" name="bookingMode" defaultValue="approval"><option value="approval">Needs my approval</option><option value="instant">Instant booking</option></Select></Field>
        )}
        <Field id="ex-reason" label="Reason (optional)" error={add.fieldErrors.reason}><Input id="ex-reason" name="reason" placeholder="e.g. Public holiday" /></Field>
        <Button type="submit" size="sm" loading={add.pending} disabled={!add.ready}>{kind === "blocked" ? "Block time" : "Add extra time"}</Button>
      </form>
    </div>
  );
}
