import { dayOf } from "@/lib/datetime";

export interface SlotLike { startsAt: string; endsAt: string; mode: "instant" | "approval" }

/** Groups open slots by the calendar day (app time zone) they start on; each day sorted by time. */
export function groupSlotsByDay<T extends SlotLike>(slots: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const s of [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    const day = dayOf(s.startsAt);
    const list = out.get(day);
    if (list) list.push(s); else out.set(day, [s]);
  }
  return out;
}

/** Package credits that can still be booked: active, not expired by the lesson time, with credit left. */
export function creditsFor(pkgs: { total_credits: number; reserved_credits: number; used_credits: number; expires_at: string | null; status: string }[], at: Date = new Date()): number {
  return pkgs
    .filter((p) => p.status === "active" && (!p.expires_at || new Date(p.expires_at) > at))
    .reduce((n, p) => n + Math.max(0, p.total_credits - p.reserved_credits - p.used_credits), 0);
}
