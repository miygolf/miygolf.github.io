// Which academy the manuals are for: BRAND=nusa (default) or BRAND=riise, the
// same switch as NEXT_PUBLIC_BRAND in the app (src/lib/brand.ts).
const fs = require("fs");
const path = require("path");

// The RIISE logo paths, traced once into the app's source.
const riisePath = (name) => {
  const src = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "..",
      "src",
      "components",
      "brand",
      "riise-paths.ts",
    ),
    "utf8",
  );
  return src.match(new RegExp(`export const ${name} = "([^"]+)"`))[1];
};

const nusaMark = (
  bg,
  fg,
) => `<svg viewBox="0 0 48 48" width="44" height="44"><rect width="48" height="48" rx="12" fill="${bg}"/>
  <path d="M10 36 C 16 18, 28 11, 37 13" fill="none" stroke="${fg}" stroke-width="3.2" stroke-linecap="round"/>
  <circle cx="37.5" cy="13" r="3.6" fill="${fg}"/><path d="M9 38.5 H 39" stroke="${fg}" stroke-width="1.6" stroke-linecap="round" opacity="0.55"/></svg>`;

const BRANDS = {
  nusa: {
    id: "nusa",
    site: "www.nusagolf.com",
    name: "NUSA Golf", // as the manuals and the demo data call the academy
    short: "NUSA",
    file: "nusa-golf", // public/manual/<file>-<role>-manual[-<lang>].pdf
    langs: ["en"],
    stages: ["Nurture", "Understand", "Strengthen", "Achieve"],
    // Chinese gloss for each stage (the app shows the English name).
    stagesZh: ["培养", "理解", "强化", "达成"],
    // Demo data: the seed's stage keys, as this academy names them.
    stageKeys: {
      nurture: "nurture",
      understand: "understand",
      strengthen: "strengthen",
      achieve: "achieve",
    },
    range: "NUSA Range",
    accent: "#0a0a0b",
    onAccent: "#ffffff",
    shots: path.join(__dirname, ".shots"),
    cover: () =>
      `<div class="brand">${nusaMark("#fff", "#0a0a0b")}<div><div class="word">NUSA</div><div class="sub">GOLF</div></div></div>`,
  },
  riise: {
    id: "riise",
    site: "www.riisegolfacademy.com",
    name: "Riise Golf Academy",
    short: "RIISE",
    file: "riise-golf",
    langs: ["en", "zh"],
    stages: ["Refine", "Inspire", "Improve", "Strengthen", "Excel"],
    stagesZh: ["精炼", "启发", "提升", "强化", "卓越"],
    stageKeys: {
      nurture: "refine",
      understand: "improve",
      strengthen: "strengthen",
      achieve: "excel",
    },
    range: "RIISE Range",
    accent: "#f3743d",
    onAccent: "#0a0a0b",
    shots: path.join(__dirname, ".shots-riise"),
    cover: () => `<div class="brand">
      <svg viewBox="0 0 48 48" width="44" height="44"><rect width="48" height="48" rx="12" fill="#f3743d"/>
        <path transform="translate(7.4 6.8) scale(0.26)" fill="#fff" fill-rule="evenodd" d="${riisePath("RIISE_MARK")}"/></svg>
      <div><svg viewBox="0 0 432 77" height="17" style="display:block"><path fill="#f3743d" fill-rule="evenodd" d="${riisePath("RIISE_WORD")}"/></svg>
        <div class="sub" style="margin-top:6px">GOLF ACADEMY</div></div></div>`,
  },
};

const id = process.env.BRAND || process.env.NEXT_PUBLIC_BRAND || "nusa";
if (!BRANDS[id]) throw new Error(`unknown BRAND ${id} (nusa or riise)`);
exports.BRAND = BRANDS[id];
exports.BRANDS = BRANDS;
