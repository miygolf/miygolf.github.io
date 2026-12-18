"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SlotPicker } from "@/components/bookings/slot-picker";
import { bookSlot, coachBook, type Slot } from "@/lib/bookings/actions";
import { formatDateTime, zonedToUtc } from "@/lib/datetime";
import { useHydrated } from "@/lib/use-hydrated";

export interface TypeOption { id: string; name: string; durationMinutes: number; priceLabel: string }
export interface LocationOption { id: string; name: string }

/** One form for both roles. `clients` is passed only for the coach, who books on a client's behalf. */
export function NewBookingForm({ types, locations, credits, clients, doneHref }: {
  types: TypeOption[]; locations: LocationOption[]; credits: number; clients?: { id: string; name: string }[]; doneHref: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [locId, setLocId] = useState(locations[0]?.id ?? "");
  const [clientId, setClientId] = useState("");
  const [slot, setSlot] = useState<Slot | null>(null);
  const [notes, setNotes] = useState("");
  const [usePackage, setUsePackage] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const coach = Boolean(clients);
  const type = types.find((t) => t.id === typeId);
  const canSubmit = Boolean(typeId && locId && slot && (!coach || clientId)) && hydrated;

  function submit() {
    if (!slot) return;
    setError(null);
    start(async () => {
      const base = { lessonTypeId: typeId, locationId: locId, startsAt: slot.startsAt, notes, paymentMode: usePackage ? ("package" as const) : ("pay_per_lesson" as const) };
      const r = coach ? await coachBook({ ...base, clientId }) : await bookSlot(base);
      if (r.ok) { toast.success(r.message); router.push(doneHref); router.refresh(); } else setError(r.error);
    });
  }

  if (types.length === 0 || locations.length === 0) {
    return <Alert variant="info">Booking is not open yet: {coach ? "add a location and a lesson type in Settings first." : "your coach has not published a location or lesson type yet."}</Alert>;
  }

  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); if (canSubmit) submit(); }}>
      {error && <Alert variant="error">{error}</Alert>}
      {coach && (
        <Field id="client" label="Client">
          <Select id="client" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">Choose a client…</option>
            {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="type" label="Lesson">
          <Select id="type" value={typeId} onChange={(e) => { setTypeId(e.target.value); setSlot(null); }}>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.durationMinutes} min</option>)}
          </Select>
        </Field>
        <Field id="location" label="Where">
          <Select id="location" value={locId} onChange={(e) => { setLocId(e.target.value); setSlot(null); }}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </Field>
      </div>

      {coach ? (
        <CoachTime onPick={setSlot} />
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-medium">Choose a time</p>
          <SlotPicker locationId={locId} lessonTypeId={typeId} value={slot?.startsAt ?? null} onChange={setSlot} />
        </div>
      )}

      {credits > 0 && (
        <label className="flex min-h-11 items-start gap-3 rounded-lg border bg-card p-3.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={usePackage} onChange={(e) => setUsePackage(e.target.checked)} />
          <span><span className="font-medium">Use a package credit</span><br /><span className="text-muted-foreground">{coach ? "Uses one of the client's package credits." : `You have ${credits} credit${credits === 1 ? "" : "s"} left.`} Without it, you pay per lesson{type ? ` (${type.priceLabel})` : ""}.</span></span>
        </label>
      )}

      <Field id="notes" label="Note for your coach (optional)" hint="For example: what you want to work on.">
        <Textarea id="notes" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>

      {slot && (
        <Alert variant="info">
          {formatDateTime(slot.startsAt, { weekday: "long" })}. {coach ? "This lesson will be confirmed straight away." : slot.mode === "instant" ? "This time books instantly." : "This time needs your coach's approval. You will be notified."}
        </Alert>
      )}
      <Button type="submit" size="lg" className="w-full sm:w-auto" loading={pending} disabled={!canSubmit}>
        {coach ? "Book lesson" : slot?.mode === "instant" ? "Book lesson" : "Send request"}
      </Button>
    </form>
  );
}

/** The coach picks any time (not limited to published hours); the database still blocks double-booking. */
function CoachTime({ onPick }: { onPick: (s: Slot | null) => void }) {
  const [local, setLocal] = useState("");
  return (
    <Field id="when" label="Date and time (Malaysia time)" hint="You can book outside your published hours. Overlaps with other lessons are refused.">
      <input
        id="when" type="datetime-local" step={900} value={local}
        className="flex h-11 w-full rounded-lg border border-input bg-card px-3.5 text-base shadow-xs sm:text-sm"
        onChange={(e) => {
          setLocal(e.target.value);
          const [date, time] = e.target.value.split("T");
          if (!date || !time) return onPick(null);
          const start = zonedToUtc(date, time);
          onPick({ startsAt: start.toISOString(), endsAt: start.toISOString(), mode: "instant" });
        }}
      />
    </Field>
  );
}
