// Gets the lines of text out of a PDF or a photo, on this device. Only used in the browser.
import type { Worker } from "tesseract.js";

export class Locked extends Error { constructor(public wrong: boolean) { super("password"); } }
export type Progress = (message: string) => void;
let ocr: Promise<Worker> | null = null;

async function reader(): Promise<Worker> {
  ocr ??= import("tesseract.js").then(({ createWorker }) => createWorker("eng", 1, { workerPath: "/scanner/worker.min.js", corePath: "/scanner", langPath: "/scanner", workerBlobURL: false }));
  try { return await ocr; } catch (e) { ocr = null; throw e; }
}

/** Grey, and big enough for small print: both help the reading a great deal. */
async function prepare(file: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(2600 / Math.max(bmp.width, bmp.height), Math.max(1, 1400 / bmp.width));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.filter = "grayscale(1) contrast(1.15)"; g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return c;
}
async function photo(image: HTMLCanvasElement): Promise<string[]> {
  const w = await reader();
  await w.setParameters({ preserve_interword_spaces: "1" });
  return (await w.recognize(image)).data.text.split("\n");
}

async function pdf(file: Blob, password: string | undefined, say: Progress): Promise<string[]> {
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  lib.GlobalWorkerOptions.workerSrc = "/scanner/pdf.worker.min.mjs";
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password });
  let doc;
  try { doc = await task.promise; }
  catch (e) { await task.destroy(); if ((e as Error).name === "PasswordException") throw new Locked(!!password); throw e; }
  try {
    const out: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, 30); n++) {
      say(`Reading page ${n} of ${doc.numPages}…`);
      const page = await doc.getPage(n), items = (await page.getTextContent()).items.flatMap((i) => ("str" in i && i.str.trim() ? [{ s: i.str, x: i.transform[4] as number, y: i.transform[5] as number }] : []));
      // words at the same height make one line, read from left to right
      const lines: { y: number; parts: typeof items }[] = [];
      for (const i of items.sort((a, b) => b.y - a.y || a.x - b.x)) { const l = lines.at(-1); if (l && Math.abs(l.y - i.y) < 3) l.parts.push(i); else lines.push({ y: i.y, parts: [i] }); }
      const text = lines.map((l) => l.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" "));
      if (text.join("").length >= 40) { out.push(...text); continue; }
      // a scanned page has no text of its own: draw it and read the picture
      const view = page.getViewport({ scale: 2.2 }), c = document.createElement("canvas"); c.width = view.width; c.height = view.height;
      await page.render({ canvas: c, viewport: view }).promise;
      out.push(...(await photo(c)));
    }
    return out;
  } finally { await task.destroy(); }
}

export const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
export async function readLines(file: File, say: Progress, password?: string): Promise<string[]> {
  if (isPdf(file)) return pdf(file, password, say);
  if (!file.type.startsWith("image/")) throw new Error("Choose a photo or a PDF.");
  say("Reading the photo…");
  return photo(await prepare(file));
}
