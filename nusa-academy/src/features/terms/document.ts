import "server-only";
import { PdfPage, pdfDocument, wrap } from "@/lib/pdf";
import { formatDate } from "@/lib/utils";
import type { Terms } from "./queries";
import { termsBlocks } from "./render";

const INK: [number, number, number] = [0.07, 0.09, 0.12];
const SLATE: [number, number, number] = [0.36, 0.38, 0.41];
const M = 56;

/** The terms as an A4 PDF (as many pages as the text needs). */
export function termsPdf(t: Terms): Uint8Array {
  const pages: PdfPage[] = [];
  const width = 595.28 - 2 * M;
  const bottom = 841.89 - 80;
  let page!: PdfPage;
  let y = 0;
  const sub = `Version ${t.version} · ${formatDate(t.published_at)}`;

  const newPage = () => {
    page = new PdfPage();
    pages.push(page);
    if (pages.length === 1) {
      page.rect(0, 0, page.width, 96, INK);
      page.text(M, 46, t.values.academy.toUpperCase(), { size: 15, bold: true, color: [1, 1, 1] });
      page.text(page.width - M, 46, "TERMS & CONDITIONS", { size: 15, bold: true, align: "right", color: [1, 1, 1] });
      page.text(page.width - M, 66, sub, { size: 9, align: "right", color: [0.75, 0.77, 0.8] });
      y = 134;
    } else {
      page.text(M, 50, `${t.values.academy} · Terms & Conditions`, { size: 9, color: SLATE });
      page.text(page.width - M, 50, sub, { size: 9, color: SLATE, align: "right" });
      page.line(M, 60, page.width - M, 60);
      y = 90;
    }
  };
  const room = (h: number) => {
    if (y + h > bottom) newPage();
  };
  const lines = (text: string, x: number, size: number, bold = false, lead = 1.45) => {
    for (const l of wrap(text, width - (x - M), size, bold)) {
      room(size * lead);
      page.text(x, y, l, { size, bold, color: INK });
      y += size * lead;
    }
  };

  newPage();
  for (const b of termsBlocks(t.text)) {
    if (b.kind === "h") {
      room(44);
      y += 12;
      lines(b.text, M, 12.5, true);
      y += 4;
    } else if (b.kind === "p") {
      lines(b.text, M, 10.5);
      y += 8;
    } else {
      for (const item of b.items) {
        room(16);
        page.text(M + 4, y, "•", { size: 10.5, color: INK });
        lines(item, M + 18, 10.5);
        y += 4;
      }
      y += 4;
    }
  }
  pages.forEach((p, i) => {
    p.line(M, p.height - 60, p.width - M, p.height - 60);
    p.text(M, p.height - 44, `${t.values.academy} · Terms & Conditions · version ${t.version}`, { size: 8, color: SLATE });
    p.text(p.width - M, p.height - 44, `Page ${i + 1} of ${pages.length}`, { size: 8, color: SLATE, align: "right" });
  });
  return pdfDocument(pages, `${t.values.academy} Terms & Conditions v${t.version}`);
}
