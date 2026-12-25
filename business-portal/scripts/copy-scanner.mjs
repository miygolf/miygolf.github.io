// The document scanner runs on the person's own device. Its files are copied next to the app, so that nothing is
// loaded from another website and no receipt or statement is ever sent to a reading service.
import fs from "node:fs";
const out = new URL("../public/scanner/", import.meta.url), from = (p) => new URL(`../node_modules/${p}`, import.meta.url);
fs.mkdirSync(out, { recursive: true });
const files = [
  "tesseract.js/dist/worker.min.js",
  // one of these is picked by the browser, by what its processor can do
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
];
for (const f of files) fs.copyFileSync(from(f), new URL(f.split("/").pop(), out));
