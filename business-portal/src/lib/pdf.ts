import "server-only";

/**
 * A small PDF writer for A4 documents (invoices, receipts, reports), without a browser or any package.
 * Uses the built-in Helvetica fonts, so no font files are bundled. Text is
 * written in WinAnsi (Latin-1 plus common punctuation); other characters
 * become "?" — names in other scripts still print, but as "?" marks.
 */

// Helvetica glyph widths (1/1000 em) for ASCII 32–126.
const W = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667,
  611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833,
  556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const WIN: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "•": 0x95, "–": 0x96, "—": 0x97, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "™": 0x99,
};

function encode(text: string): number[] {
  const out: number[] = [];
  for (const ch of text.normalize("NFC")) {
    const c = ch.codePointAt(0)!;
    if (WIN[ch] !== undefined) out.push(WIN[ch]!);
    else if (c >= 32 && c <= 126) out.push(c);
    else if (c >= 160 && c <= 255) out.push(c);
    else if (c === 10 || c === 13 || c === 9) out.push(32);
    else out.push(63); // "?"
  }
  return out;
}

export function textWidth(text: string, size: number, bold = false) {
  let w = 0;
  for (const b of encode(text)) w += b >= 32 && b <= 126 ? W[b - 32]! : 556;
  return (w * size * (bold ? 1.06 : 1)) / 1000;
}

/** Shortens text with "…" so it fits in `max` points. */
export function fit(text: string, max: number, size: number, bold = false) {
  if (textWidth(text, size, bold) <= max) return text;
  let t = text;
  while (t.length > 1 && textWidth(t + "…", size, bold) > max) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}

function literal(text: string) {
  return (
    "(" +
    encode(text)
      .map((b) => (b === 40 || b === 41 || b === 92 ? "\\" + String.fromCharCode(b) : b < 128 ? String.fromCharCode(b) : "\\" + b.toString(8).padStart(3, "0")))
      .join("") +
    ")"
  );
}

export interface Jpeg { data: Buffer; width: number; height: number; gray: boolean }
/** Reads size and colour type from a JPEG. Returns null for anything else. */
export function readJpeg(data: Buffer): Jpeg | null {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < data.length; ) {
    if (data[i] !== 0xff) { i++; continue; }
    const m = data[i + 1]!;
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { const n = data[i + 9]!; return n === 1 || n === 3 ? { data, height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7), gray: n === 1 } : null; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) { i += 2; continue; }
    i += 2 + data.readUInt16BE(i + 2);
  }
  return null;
}

type Align = "left" | "right" | "center";

export class PdfPage {
  readonly width: number;
  readonly height: number;
  private ops: string[] = [];
  image: Jpeg | null = null;
  constructor(landscape = false) { [this.width, this.height] = landscape ? [841.89, 595.28] : [595.28, 841.89]; }

  /** One JPEG per page (the logo), scaled to fit the box and aligned to its left top corner. */
  drawImage(img: Jpeg, x: number, y: number, maxW: number, maxH: number) {
    const k = Math.min(maxW / img.width, maxH / img.height), w = img.width * k, h = img.height * k;
    this.image = img;
    this.ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(this.height - y - h).toFixed(2)} cm /Im1 Do Q`);
    return { w, h };
  }

  /** y is measured from the TOP of the page (easier to lay out). */
  text(x: number, y: number, text: string, opts: { size?: number; bold?: boolean; align?: Align; color?: [number, number, number] } = {}) {
    const size = opts.size ?? 10;
    const bold = opts.bold ?? false;
    const w = textWidth(text, size, bold);
    const left = opts.align === "right" ? x - w : opts.align === "center" ? x - w / 2 : x;
    const [r, g, b] = opts.color ?? [0.07, 0.09, 0.12];
    this.ops.push(
      `BT ${r} ${g} ${b} rg /${bold ? "F2" : "F1"} ${size} Tf ${left.toFixed(2)} ${(this.height - y).toFixed(2)} Td ${literal(text)} Tj ET`,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.6, gray = 0.8) {
    this.ops.push(`${gray} G ${width} w ${x1.toFixed(2)} ${(this.height - y1).toFixed(2)} m ${x2.toFixed(2)} ${(this.height - y2).toFixed(2)} l S`);
  }

  rect(x: number, y: number, w: number, h: number, fill: [number, number, number]) {
    this.ops.push(`${fill.join(" ")} rg ${x.toFixed(2)} ${(this.height - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  /** The page's drawing commands (used by pdfDocument). */
  content() {
    return this.ops.join("\n");
  }

  /** Writes the finished one-page document. */
  toBytes(title: string): Uint8Array {
    return pdfDocument([this], title);
  }

}

/** Splits text into lines that fit `max` points (words longer than a line are cut). */
export function wrap(text: string, max: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size, bold) <= max) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    while (textWidth(line, size, bold) > max && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && textWidth(line.slice(0, cut), size, bold) > max) cut--;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Writes several A4 pages as one document. */
export function pdfDocument(pages: PdfPage[], title: string): Uint8Array {
  const n = pages.length;
  // 1 catalog, 2 pages, 3 + 2i page / 4 + 2i contents, then fonts and info.
  const font1 = 3 + 2 * n;
  const font2 = font1 + 1;
  const info = font2 + 1;
  const img = pages.find((p) => p.image)?.image ?? null, image = info + 1;
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 2 * i} 0 R`).join(" ")}] /Count ${n} >>`,
  ];
  pages.forEach((page, i) => {
    const content = page.content();
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << /Font << /F1 ${font1} 0 R /F2 ${font2} 0 R >>${img ? ` /XObject << /Im1 ${image} 0 R >>` : ""} >> /Contents ${4 + 2 * i} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    );
  });
  objects.push(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Title ${literal(title)} /Producer ${literal("Business Portal")} >>`,
  );
  if (img) objects.push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /${img.gray ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.data.length} >>\nstream\n${img.data.toString("latin1")}\nendstream`);
  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
