"use client";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { loadSlots, type Slot } from "@/lib/bookings/actions";
import { groupSlotsByDay } from "@/lib/bookings/slots";
import { addDays, formatDayLabel, formatTime, localToday } from "@/lib/datetime";
import { cn } from "@/lib/utils";

const WINDOW = 14;

/** Shows the open slots for one location + lesson type, two weeks at a time. */
export function SlotPicker({ locationId, lessonTypeId, value, onChange }: { locationId: string; lessonTypeId: string; value: string | null; onChange: (slot: Slot | null) => void }) {
  const [from, setFrom] = useState(() => localToday());
  const [result, setResult] = useState<{ key: string; slots: Slot[] | null; error: string | null } | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const today = localToday();
  const to = addDays(from, WINDOW - 1);
  const key = `${locationId}|${lessonTypeId}|${from}`;
  // The latest answer only counts if it belongs to the current choices; otherwise we are still loading.
  const current = result?.key === key ? result : null;
  const slots = current?.slots ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    let cancelled = false;
    loadSlots({ locationId, lessonTypeId, from, to }).then((r) => {
      if (!cancelled) setResult({ key, slots: r.ok ? (r.data ?? []) : null, error: r.ok ? null : r.error });
    });
    return () => { cancelled = true; };
  }, [key, locationId, lessonTypeId, from, to]);

  const byDay = useMemo(() => groupSlotsByDay(slots ?? []), [slots]);
  const days = [...byDay.keys()];
  const activeDay = day && byDay.has(day) ? day : (days[0] ?? null);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{formatDayLabel(from, { day: "numeric", month: "short" })} – {formatDayLabel(to, { day: "numeric", month: "short", year: "numeric" })}</p>
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="outline" aria-label="Earlier dates" disabled={from <= today} onClick={() => { setFrom(addDays(from, -WINDOW) < today ? today : addDays(from, -WINDOW)); onChange(null); }}><ChevronLeft aria-hidden /></Button>
          <Button type="button" size="sm" variant="outline" aria-label="Later dates" onClick={() => { setFrom(addDays(from, WINDOW)); onChange(null); }}><ChevronRight aria-hidden /></Button>
        </div>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {!error && slots === null && <div className="space-y-2" aria-busy="true" aria-label="Loading times"><Skeleton className="h-14 w-full" /><Skeleton className="h-24 w-full" /></div>}
      {!error && slots && days.length === 0 && (
        <p className="rounded-lg bg-muted px-4 py-6 text-center text-sm text-muted-foreground">No times are open in these two weeks. Try the next dates, or choose another location.</p>
      )}
      {!error && days.length > 0 && (
        <>
          <div role="tablist" aria-label="Day" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {days.map((d) => (
              <button key={d} type="button" role="tab" aria-selected={d === activeDay} onClick={() => setDay(d)}
                className={cn("flex min-h-14 min-w-16 shrink-0 flex-col items-center justify-center rounded-lg border px-3 text-sm", d === activeDay ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
                <span className="text-xs opacity-80">{formatDayLabel(d, { weekday: "short" })}</span>
                <span className="font-semibold">{formatDayLabel(d, { day: "numeric", month: "short" })}</span>
              </button>
            ))}
          </div>
          {activeDay && (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={`Times on ${formatDayLabel(activeDay)}`}>
              {(byDay.get(activeDay) ?? []).map((s) => {
                const selected = value === s.startsAt;
                return (
                  <li key={s.startsAt}>
                    <button type="button" aria-pressed={selected} onClick={() => onChange(selected ? null : s)}
                      className={cn("flex min-h-14 w-full flex-col items-center justify-center rounded-lg border text-sm font-semibold", selected ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
                      {formatTime(s.startsAt)}
                      <span className="mt-0.5">{selected ? <span className="text-[11px] font-medium opacity-90">{s.mode === "instant" ? "Instant" : "Needs approval"}</span> : <Badge variant={s.mode === "instant" ? "success" : "warning"} className="px-2 py-0 text-[10px]">{s.mode === "instant" ? "Instant" : "Request"}</Badge>}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
