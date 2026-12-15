// Screenshots for the user manuals, taken from the running app (local, with
// scripts/manual/demo.cjs data). Each shot is a phone screen, cut to at most
// MAX_H CSS pixels from the top of the page (or of a scrolled-to part).
// Run: [BRAND=riise] [SHOTS_DIR=…] node scripts/manual/capture.cjs [role…]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { SHOTS } = require('./shots.cjs');
const { BRAND } = require('./brands.cjs');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const PASS = 'Test-pass-2026';
const OUT = process.env.SHOTS_DIR || BRAND.shots;
const MAX_H = 1300;
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

async function login(browser, email) {
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  return page;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2);
  const browser = await chromium.launch();
  for (const [role, { email, shots }] of Object.entries(SHOTS)) {
    if (only.length && !only.includes(role)) continue;
    const page = await login(browser, email);
    for (const s of shots) {
      const url = typeof s.path === 'function' ? await s.path(page) : s.path;
      await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle' });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      if (wide > 391) console.warn(`WIDE ${role} ${url}: ${wide}px`);
      if (s.before) await s.before(page);
      await page.waitForTimeout(400);
      if (s.viewport) {
        await page.screenshot({ path: path.join(OUT, `${role}-${s.id}.jpg`), type: 'jpeg', quality: 82 });
        console.log('shot', `${role}-${s.id}.jpg`, page.url().replace(BASE, ''));
        continue;
      }
      // A long page: the phone menu bar would float in the middle of the picture.
      await page.addStyleTag({ content: 'nav[aria-label=Main]{display:none!important}' });
      let top = 0;
      if (s.scrollTo) {
        const el = page.locator(s.scrollTo).first();
        top = Math.max(0, (await el.evaluate((e) => e.getBoundingClientRect().top + window.scrollY)) - 80);
      }
      const total = await page.evaluate(() => document.documentElement.scrollHeight);
      const height = Math.min(s.height ?? MAX_H, total - top);
      const file = path.join(OUT, `${role}-${s.id}.jpg`);
      await page.screenshot({ path: file, type: 'jpeg', quality: 82, fullPage: true, clip: { x: 0, y: top, width: 390, height } });
      console.log('shot', path.basename(file), page.url().replace(BASE, ''));
    }
    await page.context().close();
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
