// Draws the app icons in public/icons from the mark in src/components/shell/mark.tsx.
// Needs Playwright (any install).   Usage: node scripts/make-icons.cjs
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const mark = fs.readFileSync(path.join(__dirname, "../src/components/shell/mark.tsx"), "utf8");
const paths = [...mark.matchAll(/<path [^>]+\/>/g)].map((m) => m[0].replace("strokeWidth", "stroke-width").replace("strokeLinecap", "stroke-linecap")).join("");
const out = path.join(__dirname, "../public/icons");
const jobs = [["icon-192.png", 192, 11, 1], ["icon-512.png", 512, 11, 1], ["icon-maskable-512.png", 512, 0, 0.78], ["apple-touch-icon.png", 180, 0, 0.9], ["favicon-48.png", 48, 11, 1]];
(async () => {
  fs.mkdirSync(out, { recursive: true }); const b = await chromium.launch();
  for (const [file, size, r, k] of jobs) {
    const p = await b.newPage({ viewport: { width: size, height: size } }), o = (48 - 48 * k) / 2;
    await p.setContent(`<body style="margin:0"><svg width="${size}" height="${size}" viewBox="0 0 48 48" style="display:block"><rect width="48" height="48" rx="${r}" fill="#14284b"/><g transform="translate(${o} ${o}) scale(${k})">${paths}</g></svg>`);
    await p.screenshot({ path: path.join(out, file), omitBackground: true }); await p.close();
  }
  await b.close();
})();
