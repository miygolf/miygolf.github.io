import "server-only";
import { deflateRawSync } from "node:zlib";
import type { Report } from "@/lib/reports";
// A small Excel (.xlsx) writer: real numbers and dates, so totals and filters work in Excel and Google Sheets.
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files: [string, string][]): Buffer {
  const parts: Buffer[] = [], dir: Buffer[] = []; let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text, "utf8"), z = deflateRawSync(raw), crc = crc32(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
    parts.push(h, n, z); dir.push(c, n); at += 30 + n.length + z.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, e]);
}
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (i: number): string => (i > 25 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const serial = (d: string) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000) + 25569;
// styles: 0 plain, 1 bold, 2 money, 3 bold money, 4 date, 5 title, 6 heading, 7 number, 8 bold date, 9 bold number
export function reportXlsx(r: Report, business: string): Buffer {
  const lines: string[] = []; let n = 0; const width: number[] = [];
  const add = (cells: { v: string | number | null; s: number }[]) => { n++; lines.push(`<row r="${n}">${cells.map((c, i) => { if (c.v === null || c.v === "") return ""; const ref = `${colName(i)}${n}`; return typeof c.v === "number" ? `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>` : `<c r="${ref}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`; }).join("")}</row>`); };
  add([{ v: business, s: 1 }]); add([{ v: r.title, s: 5 }]); add([{ v: [r.when, r.scope].filter(Boolean).join(" | "), s: 0 }]);
  for (const s of r.sections) {
    add([]); if (s.title) add([{ v: s.title, s: 1 }]);
    add(s.cols.map((c) => ({ v: c.label, s: 6 })));
    for (const row of s.rows) {
      const b = !!row.level;
      add(row.cells.map((c, i) => { const k = s.cols[i]!.kind; width[i] = Math.max(width[i] ?? 0, k === "money" ? 16 : k === "date" ? 12 : String(c ?? "").length + 2, s.cols[i]!.label.length + 2);
        if (c === null || c === "") return { v: null, s: 0 };
        if (k === "money") return { v: Number(c), s: b ? 3 : 2 }; if (k === "qty" || k === "pct") return { v: Number(c), s: b ? 9 : 7 }; if (k === "date") return { v: serial(String(c)), s: b ? 8 : 4 };
        return { v: String(c), s: b ? 1 : 0 }; }));
    }
  }
  add([]); for (const x of r.notes) add([{ v: x, s: 0 }]);
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${width.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, w)}" customWidth="1"/>`).join("") || '<col min="1" max="1" width="30" customWidth="1"/>'}</cols><sheetData>${lines.join("")}</sheetData></worksheet>`;
  const xf = (num: number, font: number, fill = 0) => `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00;[Red]-#,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F5B3A"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10">${xf(0, 0)}${xf(0, 1)}${xf(164, 0)}${xf(164, 1)}${xf(165, 0)}${xf(0, 2)}${xf(0, 3, 2)}${xf(0, 0)}${xf(165, 1)}${xf(0, 1)}</cellXfs></styleSheet>`;
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", pkg = "http://schemas.openxmlformats.org/package/2006", ct = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  return zip([
    ["[Content_Types].xml", `${X}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${ct}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/></Types>`],
    ["_rels/.rels", `${X}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets><sheet name="${esc(r.title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/worksheets/sheet1.xml", sheet], ["xl/styles.xml", styles],
  ]);
}
/** CSV; text that a spreadsheet would run as a formula is made harmless. */
export function reportCsv(r: Report, business: string): string {
  const q = (v: string | number | null, text = true) => { let s = v === null ? "" : String(v); if (text && typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out = [q(business), q(r.title), q([r.when, r.scope].filter(Boolean).join(" | "))];
  for (const s of r.sections) { out.push(""); if (s.title) out.push(q(s.title)); out.push(s.cols.map((c) => q(c.label)).join(",")); for (const x of s.rows) out.push(x.cells.map((c, i) => (s.cols[i]!.kind === "money" && c !== null && c !== "" ? Number(c).toFixed(2) : q(c, s.cols[i]!.kind === "text"))).join(",")); }
  out.push("", ...r.notes.map((x) => q(x)));
  return "\uFEFF" + out.join("\r\n");
}
