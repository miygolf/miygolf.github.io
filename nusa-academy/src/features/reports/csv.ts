import "server-only";

/**
 * CSV for Excel / Google Sheets. Every cell is quoted; cells that a
 * spreadsheet would run as a formula (= + - @, tab, carriage return) get a
 * leading apostrophe so a name like "=HYPERLINK(...)" stays plain text.
 */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '""';
  let s = typeof v === "number" ? String(v) : String(v);
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  // BOM so Excel reads UTF-8 names (e.g. accents) correctly.
  return "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
