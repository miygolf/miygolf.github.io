import type { PriceRange, Site, SiteLocation, SiteProgramme } from "./data";

/** "RM 250", "RM 199.50": whole ringgit without the ".00". */
export function rm(n: number): string {
  return `RM ${new Intl.NumberFormat("en-MY", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n)}`;
}

export const priceText = (p: PriceRange) => (p ? (p.from === p.to ? rm(p.from) : `from ${rm(p.from)}`) : null);

export const groupSize = (p: Pick<SiteProgramme, "max">) => (p.max === 1 ? "One to one" : `Up to ${p.max} golfers`);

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

/** "24 hours", "1 hour", "3 days" for the policy texts. */
export function hoursText(h: number): string {
  if (h >= 48 && h % 24 === 0) return `${h / 24} days`;
  return `${h} hour${h === 1 ? "" : "s"}`;
}

export const waLink = (number: string, text?: string) => `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
