import "server-only";

/**
 * A very small PDF writer for one-page A4 documents (receipts, statements).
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

type Align = "left" | "right" | "center";

export class PdfPage {
  readonly width = 595.28;
  readonly height = 841.89;
  private ops: string[] = [];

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

  /** Writes the finished document. */
  toBytes(title: string): Uint8Array {
    const content = this.ops.join("\n");
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.width} ${this.height}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
      `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
      `<< /Title ${literal(title)} /Producer (NUSA Golf Academy) >>`,
    ];
    let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets.push(Buffer.byteLength(out, "latin1"));
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = Buffer.byteLength(out, "latin1");
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
    out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new Uint8Array(Buffer.from(out, "latin1"));
  }
}
