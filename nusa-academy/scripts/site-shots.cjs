// Pictures for the public website (public/site/): crops of the real student app with the
// demo's example student, and the link-preview image. Local database with demo data only
// (supabase/demo/data.sql) and the app on http://localhost:3000.
// Run: node scripts/site-shots.cjs
const { chromium, devices } = require("playwright");
const path = require("path");
const { execFileSync } = require("child_process");
const OUT = path.join(__dirname, "..", "public", "site");
const TMP = require("os").tmpdir();
const BASE = "http://localhost:3000";
const HIDE = "nextjs-portal, nav.fixed, [data-testid=tour] { display: none !important }";

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices["iPhone 14"], deviceScaleFactor: 3 })).newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("input[name=email]", "student@demo.nusagolf.com");
  await page.fill("input[name=password]", "NusaDemo2026");
  await page.click("button[type=submit]");
  await page.waitForURL((u) => u.pathname.startsWith("/student"), { timeout: 30000 });
  const card = (heading) => page.locator('div[class*="radius-card"]').filter({ hasText: heading });
  const shot = async (locator, name) => {
    const png = path.join(TMP, `${name}.png`);
    await locator.screenshot({ path: png, omitBackground: true });
    execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], quality=86, method=6)", png, path.join(OUT, `${name}.webp`)]);
  };
  const open = async (url) => {
    await page.goto(BASE + url, { waitUntil: "networkidle" });
    await page.addStyleTag({ content: `${HIDE} div[class*="radius-card"] { border-radius: 0 !important; box-shadow: none !important; border-color: transparent !important }` });
  };
  await open("/student/progress");
  await shot(card("Latest lesson notes").first(), "app-note");
  // From the stage rail to the end of the open milestones: several cards in one picture.
  await page.setViewportSize({ width: 390, height: 2600 });
  await page.evaluate(() => {
    scrollTo(0, 0);
    // Without the cards' page around it, the heading would touch the picture's edge.
    for (const h of document.querySelectorAll("h2, h3")) if (/^milestones/i.test(h.textContent)) h.style.paddingLeft = "20px";
  });
  await page.waitForTimeout(500);
  const top = await card("Now in").first().boundingBox();
  const end = await card("7 of 10 mid irons").first().boundingBox();
  const png = path.join(TMP, "app-milestones.png");
  await page.screenshot({ path: png, clip: { x: top.x, y: top.y, width: top.width, height: end.y + end.height - top.y } });
  execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], quality=86, method=6)", png, path.join(OUT, "app-milestones.webp")]);
  await open("/student/practice");
  await shot(card("Gate putting").first(), "app-drill");

  // Link preview (WhatsApp, Instagram, Google): 1200 × 630, the same line and flight as the home page.
  const fs = require("fs");
  const flight = fs.readFileSync(path.join(__dirname, "..", "src", "features", "site", "flight.tsx"), "utf8").match(/const PATH =\s+"([^"]+)"/)[1];
  const font = fs.readFileSync(path.join(__dirname, "..", "node_modules", "geist", "dist", "fonts", "geist-sans", "Geist-Variable.woff2")).toString("base64");
  const card2 = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await card2.setContent(`<style>
    @font-face { font-family: G; src: url(data:font/woff2;base64,${font}); font-weight: 100 900 }
    body { margin: 0; width: 1200px; height: 630px; background: #0a0a0b; color: #fff; font-family: G; position: relative; overflow: hidden }
    h1 { position: absolute; left: 72px; top: 150px; margin: 0; font-size: 92px; line-height: 1; letter-spacing: -.04em; font-weight: 600 }
    .logo { position: absolute; left: 72px; top: 60px; display: flex; gap: 16px; align-items: center; font-size: 30px; font-weight: 600; letter-spacing: .02em }
    .fl { position: absolute; left: 72px; top: 395px; width: 1128px }
  </style>
  <div class="logo"><svg width="52" height="52" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="#fff"/><path d="M10 36 C 16 18, 28 11, 37 13" fill="none" stroke="#0a0a0b" stroke-width="3.2" stroke-linecap="round"/><circle cx="37.5" cy="13" r="3.6" fill="#0a0a0b"/><path d="M9 38.5 H 39" stroke="#0a0a0b" stroke-width="1.6" stroke-linecap="round" opacity=".55"/></svg>NUSA Golf</div>
  <h1>Golf coaching with<br>a plan you can follow.</h1>
  <svg class="fl" viewBox="0 0 1128 210"><path d="M0 200H1128" stroke="#3a3d44" stroke-width="1.5"/><path d="${flight}" fill="none" stroke="#d3d7dd" stroke-width="4" stroke-linecap="round"/><path d="M1022 200V112L1070 128L1022 145" fill="none" stroke="#a9afb9" stroke-width="2.5" stroke-linejoin="round"/><circle cx="1000" cy="192" r="9" fill="#fff"/></svg>`);
  await card2.evaluate(() => document.fonts.ready);
  await card2.screenshot({ path: path.join(OUT, "nusa-share.png") });
  await browser.close();
})();
