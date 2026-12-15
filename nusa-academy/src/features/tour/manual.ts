import { BRAND, type ManualLang } from "@/lib/brand";
import type { TourKey } from "./steps";

export type ManualLink = { href: string; lang: ManualLang; label: string };

const LABEL: Record<ManualLang, string> = {
  en: "Download the full user manual (PDF)",
  zh: "下载中文版用户手册 (PDF)",
};

/**
 * The user manuals (PDF) for each portal, one per language, served from public/manual/.
 * Built by scripts/manual/build.cjs. Empty for an academy that has no manuals yet.
 */
export const manualLinks = (portal: TourKey): ManualLink[] =>
  BRAND.manualPrefix
    ? BRAND.manualLangs.map((lang, i) => ({
        href: `/manual/${BRAND.manualPrefix}-${portal}-manual${i === 0 ? "" : `-${lang}`}.pdf`,
        lang,
        label: LABEL[lang],
      }))
    : [];
