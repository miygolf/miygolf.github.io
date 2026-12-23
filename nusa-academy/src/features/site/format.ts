import { minutesLabel } from "@/features/programmes/constants";
import type { PriceRange, Site, SiteLocation, SiteProgramme } from "./data";

/** "RM 250", "RM 199.50": whole ringgit without the ".00". */
export function rm(n: number): string {
  return `RM ${new Intl.NumberFormat("en-MY", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n)}`;
}

export const priceText = (p: PriceRange) => (p ? (p.from === p.to ? rm(p.from) : `from ${rm(p.from)}`) : null);

/** Staff sometimes set up a bundle ("Package of 5 Lesson") as a lesson type: it is listed last and never called a single lesson. */
export const isBundle = (p: { name: string }) => /\b(package|pakej|bundle)\b/i.test(p.name);

/** A group lesson whose size was left at 1: the size is not known, so none is stated. */
export const groupWithoutSize = (p: { name: string; category: string; max: number }) =>
  p.max === 1 && (p.category === "group" || p.category === "semi_private" || /\b(group|clinic|class)\b/i.test(p.name));

export const groupSize = (p: Pick<SiteProgramme, "max" | "name" | "category">) => (groupWithoutSize(p) ? "Group" : p.max === 1 ? "One to one" : `Up to ${p.max} golfers`);

/** "1 h", or "1 h per lesson" for a bundle. */
export const lengthText = (p: Pick<SiteProgramme, "minutes" | "name">) => `${minutesLabel(p.minutes)}${isBundle(p) ? " per lesson" : ""}`;

/** Free times are on the website: a coach is shown, and there is a lesson to book. */
export const hasTimes = (site: Site) => site.coaches.length > 0 && site.programmes.some((p) => bookable(site, p));

/** The lesson can be booked online somewhere: a place without lesson hours never has a free time. */
export const bookable = (site: Pick<Site, "locations">, p: Pick<SiteProgramme, "locationIds">) => site.locations.some((l) => l.hours.length > 0 && p.locationIds.includes(l.id));

/** "a, b and c" */
export const listText = (x: string[], word = "and") => (x.length < 2 ? (x[0] ?? "") : `${x.slice(0, -1).join(", ")} ${word} ${x.at(-1)}`);


const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];

/** "7 am", "9:30 pm" */
export function clock(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  return `${h! % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h! < 12 ? "am" : "pm"}`;
}

/** Opening hours with equal days in a row joined: [{ days: "Tue–Thu", hours: "7 am – 9 pm" }, …]. */
export function openingHours(l: Pick<SiteLocation, "hours">): { days: string; hours: string; closed: boolean }[] {
  if (l.hours.length === 0) return [];
  const text = (d: number) => l.hours.filter((h) => h.weekday === d).map((h) => `${clock(h.opens)} – ${clock(h.closes)}`).join(", ");
  const out: { first: number; last: number; hours: string }[] = [];
  for (const d of ORDER) {
    const hours = text(d);
    const prev = out[out.length - 1];
    if (prev && prev.hours === hours) prev.last = d;
    else out.push({ first: d, last: d, hours });
  }
  return out.map((r) => ({
    days: r.first === r.last ? DAYS[r.first]! : `${DAYS[r.first]}–${DAYS[r.last]}`,
    hours: r.hours || "Closed",
    closed: !r.hours,
  }));
}

/** Whether any price is on the website now: words like "Lessons and prices" are used only then. */
export const hasPrices = (site: Site) => site.programmes.some((p) => p.price) || site.packages.some((k) => k.price);

/**
 * An address as lines, whatever staff typed in the street lines: the postcode,
 * city and state come from their own fields, so repeats of them (and stray
 * commas) are left out of the street.
 */
export function addressLines(l: { line1: string; line2: string | null; postcode: string | null; city: string; state: string }): string[] {
  const place = [l.postcode, l.city].filter(Boolean).join(" ");
  const repeats = new Set([place, l.postcode, l.city, l.state, "Malaysia"].map((x) => (x ?? "").trim().toLowerCase()));
  const street = [l.line1, l.line2].map((line) =>
    (line ?? "").split(",").map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x && !repeats.has(x.toLowerCase())).join(", "),
  );
  return [...street, place, l.state !== l.city ? l.state : ""].filter(Boolean);
}

/** The days with lessons, for a list of places: "Tue–Thu, Sat–Sun". */
export function lessonDays(l: Pick<SiteLocation, "hours">): string {
  const open = new Set(l.hours.map((h) => h.weekday));
  const runs: number[][] = [];
  for (const d of ORDER) {
    if (!open.has(d)) continue;
    const last = runs.at(-1);
    if (last && ORDER.indexOf(d) === ORDER.indexOf(last.at(-1)!) + 1) last.push(d);
    else runs.push([d]);
  }
  return open.size === 7 ? "every day" : runs.map((r) => (r.length === 1 ? DAYS[r[0]!] : `${DAYS[r[0]!]}–${DAYS[r.at(-1)!]}`)).join(", ");
}

/** "24 hours", "1 hour", "3 days" for the policy texts. */
export function hoursText(h: number): string {
  if (h >= 48 && h % 24 === 0) return `${h / 24} days`;
  return `${h} hour${h === 1 ? "" : "s"}`;
}

export const waLink = (number: string, text?: string) => `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
