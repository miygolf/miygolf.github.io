/**
 * One codebase, several academies. Each academy is its own Vercel project and
 * its own Supabase project; NEXT_PUBLIC_BRAND picks the look and wording at
 * build time ("nusa" when unset, so Nusa Golf never needs the variable).
 *
 * The academy name shown in the app still comes from Settings (academy.name);
 * `defaultName` is only the fallback.
 */

export type BrandId = "nusa" | "riise";

export type Stage = { key: string; letter: string; name: string; line: string };

export type ManualLang = "en" | "zh";

export type Brand = {
  id: BrandId;
  defaultName: string;
  /** One word for "Open NUSA", "New to NUSA?" */
  short: string;
  /** "NUSA Journey" */
  journey: string;
  stages: readonly Stage[];
  /** Status bar and installed-app colours. */
  themeColor: string;
  backgroundColor: string;
  /** Folder in /public with icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png, icon.svg. */
  iconDir: string;
  /** Domain part of calendar UIDs. Never change it for a live academy: calendars match lessons by it. */
  uidDomain: string;
  /** Start of download file names. */
  fileSlug: string;
  /** Manual PDFs in /public/manual, or null when this academy has none yet. */
  manualPrefix: string | null;
  /** Full public website (home, lessons, coaches, locations, free times). Off: only a sign-in landing page, not listed by search engines. */
  publicSite: boolean;
  /** Languages the manuals come in; the first is the default (file without a suffix), others end in -<lang>. */
  manualLangs: readonly ManualLang[];
};

const NUSA: Brand = {
  id: "nusa",
  defaultName: "Nusa Golf",
  short: "NUSA",
  journey: "NUSA Journey",
  stages: [
    { key: "nurture", letter: "N", name: "Nurture", line: "Assess, listen, set goals" },
    { key: "understand", letter: "U", name: "Understand", line: "Diagnose the swing and game" },
    { key: "strengthen", letter: "S", name: "Strengthen", line: "Drills, practice, training" },
    { key: "achieve", letter: "A", name: "Achieve", line: "Milestones on the course" },
  ],
  themeColor: "#0a0a0b",
  backgroundColor: "#0a0a0b",
  iconDir: "/icons",
  uidDomain: "nusa-golf-academy",
  fileSlug: "nusa",
  manualPrefix: "nusa-golf",
  publicSite: true,
  manualLangs: ["en"],
};

const RIISE: Brand = {
  id: "riise",
  defaultName: "Riise Golf Academy",
  short: "RIISE",
  journey: "RIISE Journey",
  stages: [
    { key: "refine", letter: "R", name: "Refine", line: "Assess, refine the basics, set goals" },
    { key: "inspire", letter: "I", name: "Inspire", line: "Build belief and a clear plan" },
    { key: "improve", letter: "I", name: "Improve", line: "Fix the swing, step by step" },
    { key: "strengthen", letter: "S", name: "Strengthen", line: "Drills, practice, training" },
    { key: "excel", letter: "E", name: "Excel", line: "Perform on the course" },
  ],
  themeColor: "#0a0a0b",
  backgroundColor: "#ffffff",
  iconDir: "/brands/riise",
  uidDomain: "riise-golf-academy",
  fileSlug: "riise",
  manualPrefix: "riise-golf",
  publicSite: false,
  manualLangs: ["en", "zh"],
};

export const BRANDS: Record<BrandId, Brand> = { nusa: NUSA, riise: RIISE };

export const BRAND: Brand = process.env.NEXT_PUBLIC_BRAND === "riise" ? RIISE : NUSA;

export const STAGE_LIST = BRAND.stages;
export const STAGE_LETTERS = BRAND.stages.map((s) => s.letter).join(" · ");
export const STAGE_NAMES = BRAND.stages.map((s) => s.name).join(" · ");
