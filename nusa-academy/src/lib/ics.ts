import "server-only";
import { BRAND } from "@/lib/brand";

/** iCalendar (RFC 5545) helpers shared by the lesson download and the coach feed. */

/** UTC date-time: 20261215T080000Z */
export const icsStamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Text values: escape \ ; , and line breaks. */
export const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Fold lines longer than 75 octets (continuation lines start with a space). */
export function icsFold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 74) {
    let cut = 74;
    while (Buffer.byteLength(rest.slice(0, cut)) > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

/** A whole calendar from header lines and VEVENT blocks (each a list of lines). */
export function icsCalendar(header: string[], events: string[][], method: "PUBLISH" | "REQUEST" | "CANCEL" = "PUBLISH") {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${BRAND.defaultName}//Lessons//EN`,
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    ...header,
    ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]),
    "END:VCALENDAR",
  ];
  return lines.map(icsFold).join("\r\n") + "\r\n";
}
