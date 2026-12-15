import ICAL from "ical.js";
import { BRAND } from "@/lib/brand";

/**
 * Reads busy times out of an iCalendar file (a coach's own calendar).
 * Only start and end times come out: titles, places and guests are never kept.
 *
 * Counted as busy: every event in the window, including repeating ones
 * (RRULE/RDATE, with EXDATE and moved or cancelled single occurrences), unless
 *   - it is cancelled, or marked "Free" (TRANSP:TRANSPARENT, or Outlook's
 *     X-MICROSOFT-CDO-BUSYSTATUS:FREE),
 *   - the calendar's owner declined it,
 *   - it is one of the academy's own lessons (UID …@<brand uid domain>, e.g. nusa-golf-academy).
 * All-day entries come out as days ({d, to}); the database turns them into
 * whole days in the academy's time zone.
 */

export type BusyBlock = { s: string; e: string } | { d: string; to: string };

type Ctx = {
  fallbackTz: string;
  zones: Map<string, ICAL.Timezone>;
  owners: Set<string>;
  from: number;
  to: number;
};

const ACADEMY_UID = new RegExp(`@${BRAND.uidDomain}$`, "i"); // letters and hyphens only
const MAX_OCCURRENCES_PER_EVENT = 20000;
const MAX_BLOCKS = 5000;

const fmtCache = new Map<string, Intl.DateTimeFormat | null>();
function formatter(tz: string): Intl.DateTimeFormat | null {
  if (!fmtCache.has(tz)) {
    try {
      fmtCache.set(
        tz,
        new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          hourCycle: "h23",
          year: "numeric",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "numeric",
          second: "numeric",
        }),
      );
    } catch {
      fmtCache.set(tz, null);
    }
  }
  return fmtCache.get(tz) ?? null;
}

/** Offset of `tz` from UTC at instant `ms`, in ms. */
function offsetAt(ms: number, f: Intl.DateTimeFormat): number {
  const p = { year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
  for (const part of f.formatToParts(new Date(ms))) if (part.type in p) p[part.type as keyof typeof p] = Number(part.value);
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour === 24 ? 0 : p.hour, p.minute, p.second);
  return local - Math.floor(ms / 1000) * 1000;
}

/** A wall-clock time in an IANA zone as an instant. */
function zonedToMs(y: number, mo: number, d: number, h: number, mi: number, s: number, f: Intl.DateTimeFormat): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const first = offsetAt(guess, f);
  let ms = guess - first;
  const second = offsetAt(ms, f);
  if (second !== first) ms = guess - second;
  return ms;
}

/** An ICAL date-time as an instant, whatever zone it was written in. */
function instant(t: ICAL.Time, ctx: Ctx, tzHint?: string): number {
  const zone = t.zone as ICAL.Timezone | undefined;
  if (zone && zone.tzid && zone.tzid !== "floating") return t.toJSDate().getTime();
  const tzid = (t as unknown as { timezone?: string }).timezone ?? tzHint;
  const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  if (tzid) {
    const f = formatter(tzid);
    if (f) return zonedToMs(t.year, t.month, t.day, t.hour, t.minute, t.second, f);
    // Not a zone name the server knows (Outlook writes Windows names): use the
    // calendar's own VTIMEZONE rules.
    const own = ctx.zones.get(tzid);
    if (own) return wall - own.utcOffset(t.clone()) * 1000;
  }
  const f = formatter(ctx.fallbackTz);
  return f ? zonedToMs(t.year, t.month, t.day, t.hour, t.minute, t.second, f) : wall;
}

function ymd(t: ICAL.Time): string {
  return `${String(t.year).padStart(4, "0")}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
}

function textValue(c: ICAL.Component, name: string): string {
  const v = c.getFirstPropertyValue(name);
  return typeof v === "string" ? v.trim().toUpperCase() : "";
}

function mailboxOf(v: unknown): string {
  return String(v ?? "")
    .replace(/^mailto:/i, "")
    .trim()
    .toLowerCase();
}

/** Free, cancelled, declined by the owner, or an academy lesson: not busy. */
function ignored(c: ICAL.Component, ctx: Ctx): boolean {
  const uid = String(c.getFirstPropertyValue("uid") ?? "");
  if (ACADEMY_UID.test(uid)) return true;
  if (textValue(c, "status") === "CANCELLED") return true;
  if (textValue(c, "transp") === "TRANSPARENT") return true;
  if (textValue(c, "x-microsoft-cdo-busystatus") === "FREE") return true;
  if (ctx.owners.size) {
    for (const a of c.getAllProperties("attendee")) {
      if (ctx.owners.has(mailboxOf(a.getFirstValue())) && String(a.getParameter("partstat") ?? "").toUpperCase() === "DECLINED") return true;
    }
  }
  return false;
}

function tzOf(c: ICAL.Component): string | undefined {
  const p = c.getFirstProperty("dtstart");
  const tz = p?.getParameter("tzid");
  return typeof tz === "string" ? tz : undefined;
}

/** Adds the entry if it falls in the window; says whether it did. */
function push(out: BusyBlock[], start: ICAL.Time, end: ICAL.Time, ctx: Ctx, tzHint?: string): boolean {
  if (start.isDate) {
    let last = end;
    if (!end || end.compare(start) <= 0) {
      last = start.clone();
      last.adjust(1, 0, 0, 0);
    }
    const s = Date.UTC(start.year, start.month - 1, start.day);
    const e = Date.UTC(last.year, last.month - 1, last.day);
    if (e <= ctx.from - 86_400_000 || s >= ctx.to + 86_400_000) return false;
    out.push({ d: ymd(start), to: ymd(last) });
    return true;
  }
  const s = instant(start, ctx, tzHint);
  const e = end ? instant(end, ctx, tzHint) : s;
  if (!(e > s) || e <= ctx.from || s >= ctx.to) return false;
  out.push({ s: new Date(s).toISOString(), e: new Date(e).toISOString() });
  return true;
}

/** What was in the file, so a coach can tell an empty or wrong calendar from a working one. */
export type BusyStats = { calendarName: string | null; events: number; ignoredInWindow: number };

export function parseBusy(
  ics: string,
  opts: { from: Date; to: Date; fallbackTz: string; ownerEmails?: string[] },
): BusyBlock[] {
  return readBusy(ics, opts).blocks;
}

export function readBusy(
  ics: string,
  opts: { from: Date; to: Date; fallbackTz: string; ownerEmails?: string[] },
): { blocks: BusyBlock[]; stats: BusyStats } {
  const root = new ICAL.Component(ICAL.parse(ics));
  const cal = root.name === "vcalendar" ? root : root.getFirstSubcomponent("vcalendar") ?? root;
  const ctx: Ctx = {
    fallbackTz: opts.fallbackTz,
    zones: new Map(),
    owners: new Set((opts.ownerEmails ?? []).map(mailboxOf).filter(Boolean)),
    from: opts.from.getTime(),
    to: opts.to.getTime(),
  };
  const rawName = cal.getFirstPropertyValue("x-wr-calname");
  const calName = mailboxOf(rawName);
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(calName)) ctx.owners.add(calName);
  for (const vtz of cal.getAllSubcomponents("vtimezone")) {
    const id = vtz.getFirstPropertyValue("tzid");
    if (typeof id === "string") ctx.zones.set(id, new ICAL.Timezone(vtz));
  }

  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  const vevents = cal.getAllSubcomponents("vevent");
  let noUid = 0;
  for (const v of vevents) {
    const ev = new ICAL.Event(v);
    if (!v.getFirstProperty("dtstart")) continue;
    if (ev.isRecurrenceException()) exceptions.push(ev);
    else masters.set(ev.uid || `no-uid-${noUid++}`, ev);
  }
  const loose: ICAL.Event[] = [];
  for (const ex of exceptions) {
    const master = masters.get(ex.uid);
    if (master && master.isRecurring()) master.relateException(ex);
    else loose.push(ex);
  }

  // Occurrences are walked a month past the window, so an occurrence moved
  // into the window from later on is still found.
  const walkUntil = ctx.to + 31 * 86_400_000;
  const out: BusyBlock[] = [];
  let ignoredInWindow = 0;
  for (const ev of [...masters.values(), ...loose]) {
    const tzHint = tzOf(ev.component);
    if (!ev.isRecurring() || ev.isRecurrenceException()) {
      if (!ignored(ev.component, ctx)) push(out, ev.startDate, ev.endDate, ctx, tzHint);
      else if (push([], ev.startDate, ev.endDate, ctx, tzHint)) ignoredInWindow++;
      continue;
    }
    const it = ev.iterator();
    for (let i = 0; i < MAX_OCCURRENCES_PER_EVENT; i++) {
      const next = it.next();
      if (!next) break;
      if (instant(next, ctx, tzHint) > walkUntil) break;
      const d = ev.getOccurrenceDetails(next);
      if (ignored(d.item.component, ctx)) {
        if (push([], d.startDate, d.endDate, ctx, tzOf(d.item.component) ?? tzHint)) ignoredInWindow++;
        continue;
      }
      push(out, d.startDate, d.endDate, ctx, tzOf(d.item.component) ?? tzHint);
    }
  }
  return {
    blocks: merge(out).slice(0, MAX_BLOCKS),
    stats: { calendarName: typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 120) : null, events: vevents.length, ignoredInWindow },
  };
}

/** Joins overlapping timed blocks and repeated days, so fewer rows are stored. */
function merge(blocks: BusyBlock[]): BusyBlock[] {
  const days = new Map<string, BusyBlock>();
  const timed: { s: number; e: number }[] = [];
  for (const b of blocks) {
    if ("d" in b) days.set(`${b.d}/${b.to}`, b);
    else timed.push({ s: Date.parse(b.s), e: Date.parse(b.e) });
  }
  timed.sort((a, b) => a.s - b.s);
  const joined: { s: number; e: number }[] = [];
  for (const t of timed) {
    const last = joined[joined.length - 1];
    if (last && t.s <= last.e) last.e = Math.max(last.e, t.e);
    else joined.push({ ...t });
  }
  return [
    ...[...days.values()],
    ...joined.map((t) => ({ s: new Date(t.s).toISOString(), e: new Date(t.e).toISOString() })),
  ];
}
