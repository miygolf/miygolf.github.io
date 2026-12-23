import { dayLabel, timeOf, ymdOf } from "@/features/booking/time";
import { clock } from "./format";
import type { FreeTime, Site, SiteCoach, SiteLocation } from "./data";

export type Slot = { at: string; ymd: string; time: string; part: "Morning" | "Afternoon" | "Evening"; coach: SiteCoach; places: SiteLocation[]; instant: boolean; left: number | null };

/** One line per coach and start time. A coach free at two places at that time gets one line with both. */
export function groupTimes(site: Site, times: FreeTime[]): Slot[] {
  const coaches = new Map(site.coaches.map((c) => [c.id, c]));
  const places = new Map(site.locations.map((l) => [l.id, l]));
  const out = new Map<string, Slot>();
  for (const t of times) {
    const coach = coaches.get(t.coachId);
    const place = places.get(t.locationId);
    if (!coach || !place) continue;
    const key = `${t.at}|${t.coachId}`;
    const s = out.get(key);
    const hm = timeOf(t.at, place.timezone);
    if (s) s.places.push(place);
    else out.set(key, { at: t.at, ymd: ymdOf(t.at, place.timezone), time: clock(hm), part: hm < "12:00" ? "Morning" : hm < "18:00" ? "Afternoon" : "Evening", coach, places: [place], instant: t.instant, left: t.left });
  }
  return [...out.values()];
}

/** Link to the booking step for a time. With several places the visitor picks one there. */
export function bookHref(q: { programme?: string; coach?: string; location?: string; at?: string }): string {
  const p = new URLSearchParams();
  for (const k of ["programme", "location", "coach", "at"] as const) if (q[k]) p.set(k, q[k]);
  const s = p.toString();
  return s ? `/book?${s}` : "/book";
}

/**
 * A few times that show the choice of a day: the first of each coach, then the
 * rest spread over the day, in time order.
 */
export function sampleDay(slots: Slot[], n: number): Slot[] {
  if (slots.length <= n) return slots;
  const pick = new Set<Slot>();
  for (const id of new Set(slots.map((s) => s.coach.id))) if (pick.size < n) pick.add(slots.find((s) => s.coach.id === id)!);
  const step = slots.length / n;
  for (let i = 0; i < n && pick.size < n; i++) pick.add(slots[Math.floor(i * step)]!);
  for (const s of slots) if (pick.size < n) pick.add(s);
  return slots.filter((s) => pick.has(s));
}

export const longDay = (ymd: string) => dayLabel(ymd, { weekday: "long", month: "long" });

/** "8 am to 9 am", in the place's own time. */
export const clockRange = (from: string, to: string, tz?: string) => `${clock(timeOf(from, tz))} to ${clock(timeOf(to, tz))}`;
