// Regenerates the PWA icons in public/icons from the brand logo (scripts/brand/mygt-logo.jpg, 2048x2048).
// The logo is cropped to its centre 1400 px: the mark and lettering then fill about 60% of the icon, which keeps
// everything inside the "safe zone" Android uses when it masks icons into circles or squircles.
// Needs Playwright (any install).   Usage: node scripts/make-icons.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "brand", "mygt-logo.jpg");
const OUT = path.join(__dirname, "..", "public", "icons");
const CROP = { x: 324, y: 324, size: 1400, full: 2048 };
const jobs = [["icon-192.png", 192], ["icon-512.png", 512], ["icon-maskable-512.png", 512], ["apple-touch-icon.png", 180], ["favicon-48.png", 48]];
const dataUrl = `data:image/jpeg;base64,${fs.readFileSync(SRC).toString("base64")}`;

(async () => {
  const browser = await chromium.launch();
  for (const [file, size] of jobs) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const scale = size / CROP.size;
    await page.setContent(`<html><body style="margin:0;overflow:hidden"><img src="${dataUrl}" style="display:block;width:${CROP.full * scale}px;height:${CROP.full * scale}px;margin:${-CROP.y * scale}px 0 0 ${-CROP.x * scale}px;image-rendering:auto"></body></html>`);
    await page.waitForFunction(() => document.images[0].complete);
    await page.screenshot({ path: path.join(OUT, file), clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
    console.log("wrote", file);
  }
  await browser.close();
})();
