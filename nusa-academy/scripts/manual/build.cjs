// Builds the user manuals (one PDF per portal) into public/manual/ from
// content.cjs and the screenshots taken by capture.cjs.
// Run: [BRAND=riise] [SHOTS_DIR=…] node scripts/manual/build.cjs [--lang=zh] [role…]
// Every language of the academy (brands.cjs) unless --lang is given. The first
// language is the plain file name; others end in -<lang> (…-manual-zh.pdf).
//
// Whole procedure (local development database only):
//   npx supabase db reset && node tests/e2e/phase3.e2e.cjs && node scripts/manual/demo.cjs
//   rm -rf .next/cache/fetch-cache, restart the app, then capture.cjs and build.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const { BRAND: B } = require("./brands.cjs");

const SHOTS = process.env.SHOTS_DIR || B.shots;
const OUT = path.join(__dirname, "..", "..", "public", "manual");

// The words around the content, per language.
const LANG = {
  en: {
    content: () => require("./content.cjs")(B),
    html: "en",
    font: "Inter, system-ui, sans-serif",
    edition: new Date().toLocaleDateString("en-GB", {
      month: "long",
      year: "numeric",
    }),
    contents: "Contents",
    tip: "Tip",
    help: "<b>Need help?</b> Tap <b>?</b> at the top of the app to replay the guide of your home page, or contact the academy. Pictures in this guide show example names and data.",
  },
  zh: {
    content: () => require("./content.zh.cjs")(B),
    html: "zh-Hans",
    font: "Inter, 'Noto Sans CJK SC', 'Noto Sans SC', 'WenQuanYi Zen Hei', sans-serif",
    edition: `${new Date().getFullYear()}年${new Date().getMonth() + 1}月`,
    contents: "目录",
    tip: "提示",
    help: "<b>需要帮助？</b>点应用顶部的 <b>?</b> 重播首页导览，或联系学院。本指南的图片使用示例姓名和资料。",
  },
};

const esc = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// **bold** → <b>
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");

function picture(role, id) {
  const file = path.join(SHOTS, `${role}-${id}.jpg`);
  if (!fs.existsSync(file))
    throw new Error(`missing screenshot ${role}-${id}.jpg`);
  return `<figure class="phone"><img src="data:image/jpeg;base64,${fs.readFileSync(file).toString("base64")}" alt=""></figure>`;
}

function html(role, m, L, SITE) {
  const sections = m.sections
    .map(
      (s, i) => `
    <section>
      <h2><span>${i + 1}</span>${esc(s.title)}</h2>
      <p class="lead">${md(s.lead)}</p>
      <div class="shots n${s.shots.length}">${s.shots.map((id) => picture(role, id)).join("")}</div>
      ${s.steps.length ? `<ol>${s.steps.map((t) => `<li>${md(t)}</li>`).join("")}</ol>` : ""}
      ${s.tip ? `<p class="tip"><b>${L.tip}</b> ${md(s.tip)}</p>` : ""}
    </section>`,
    )
    .join("");
  const contents = m.sections
    .map((s, i) => `<li><span>${i + 1}</span>${esc(s.title)}</li>`)
    .join("");
  return `<!doctype html><html lang="${L.html}"><head><meta charset="utf-8"><title>${esc(B.name)} · ${esc(m.title)}</title><style>
  @page { size: A4; margin: 16mm 15mm 18mm; }
  @page :first { margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 10.5pt/1.5 ${L.font}; color: #0a0a0b; }
  b { font-weight: 600; }
  .cover { height: 297mm; padding: 26mm 22mm; background: #0a0a0b; color: #fff;
           display: flex; flex-direction: column; break-after: page; }
  .brand { display: flex; align-items: center; gap: 14px; }
  .brand .word { font-weight: 600; letter-spacing: .32em; font-size: 15pt; }
  .brand .sub { letter-spacing: .3em; font-size: 7.5pt; color: #9ba1aa; margin-top: 2px; }
  .cover h1 { font: 600 34pt/1.1 'Inter Display', ${L.font}; letter-spacing: -.02em; margin: auto 0 8mm; }
  .cover .intro { font-size: 12.5pt; line-height: 1.55; color: #d3d7dd; max-width: 135mm; margin: 0 0 14mm; }
  .cover .meta { font-size: 9pt; color: #9ba1aa; letter-spacing: .04em; }
  .contents h2 { font: 600 16pt 'Inter Display', ${L.font}; margin: 0 0 6mm; }
  .contents ol { list-style: none; padding: 0; margin: 0; columns: 2; column-gap: 12mm; }
  .contents li { padding: 2.2mm 0; border-bottom: .3mm solid #e6e8eb; break-inside: avoid; }
  .contents li span { display: inline-block; width: 8mm; color: #6b7280; font-variant-numeric: tabular-nums; }
  .contents { break-after: page; }
  section { break-inside: avoid; padding-bottom: 9mm; }
  section + section { border-top: .3mm solid #e6e8eb; padding-top: 7mm; }
  h2 { font: 600 15pt/1.25 'Inter Display', ${L.font}; margin: 0 0 2mm; display: flex; gap: 3mm; align-items: baseline; }
  h2 span { font: 600 9pt Inter; color: ${B.onAccent}; background: ${B.accent}; border-radius: 99px; min-width: 6.5mm; height: 6.5mm;
            display: inline-grid; place-items: center; transform: translateY(-.6mm); }
  .lead { margin: 0 0 4mm; color: #30343a; }
  .shots { display: flex; gap: 6mm; margin: 0 0 4mm; align-items: flex-start; }
  .phone { margin: 0; width: 52mm; max-height: 104mm; overflow: hidden; border-radius: 4.5mm; border: .5mm solid #0a0a0b;
           box-shadow: 0 1mm 3mm rgba(10,10,11,.12); }
  .shots.n1 .phone { width: 60mm; max-height: 118mm; }
  .phone img { width: 100%; display: block; }
  ol { margin: 0; padding-left: 5.5mm; }
  ol li { margin: 0 0 1.6mm; padding-left: 1mm; }
  .tip { margin: 3mm 0 0; padding: 3mm 4mm; background: ${B.id === "nusa" ? "#f4f5f7" : "#fef1ea"}; border-radius: 3mm; color: #30343a; }
  .tip b { display: inline-block; margin-right: 2mm; text-transform: uppercase; font-size: 7.5pt; letter-spacing: .14em; color: ${B.id === "nusa" ? "#0a0a0b" : "#c2521f"}; }
  .help { break-before: avoid; margin-top: 4mm; padding: 5mm; border: .3mm solid #e6e8eb; border-radius: 3mm; color: #30343a; }
  </style></head><body>
  <div class="cover">
    ${B.cover()}
    <h1>${esc(m.title)}</h1>
    <p class="intro">${md(m.intro)}</p>
    <p class="meta">${esc(SITE)} · ${L.edition}</p>
  </div>
  <div class="contents"><h2>${L.contents}</h2><ol>${contents}</ol></div>
  ${sections}
  <p class="help">${L.help}</p>
  </body></html>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const args = process.argv.slice(2);
  const langArg = args.find((a) => a.startsWith("--lang="))?.slice(7);
  const only = args.filter((a) => !a.startsWith("--"));
  if (langArg && !B.langs.includes(langArg))
    throw new Error(`${B.id} manuals come in ${B.langs.join(", ")}`);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const lang of langArg ? [langArg] : B.langs) {
    const L = LANG[lang];
    const { MANUALS, SITE } = L.content();
    for (const [role, m] of Object.entries(MANUALS)) {
      if (only.length && !only.includes(role)) continue;
      await page.setContent(html(role, m, L, SITE), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const file = path.join(
        OUT,
        `${B.file}-${role}-manual${lang === B.langs[0] ? "" : `-${lang}`}.pdf`,
      );
      await page.pdf({
        path: file,
        format: "A4",
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate: `<div style="font:7.5pt ${L.font.replace(/"/g, "'")};color:#8a9099;width:100%;padding:0 15mm;display:flex;justify-content:space-between">
        <span>${esc(B.name)} · ${esc(m.title)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
        preferCSSPageSize: true,
        tagged: true,
      });
      console.log(
        `${path.relative(process.cwd(), file)}  ${(fs.statSync(file).size / 1024).toFixed(0)} KB`,
      );
    }
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
