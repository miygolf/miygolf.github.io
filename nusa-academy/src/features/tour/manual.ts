import { BRAND } from "@/lib/brand";
import type { TourKey } from "./steps";

/**
 * The user manual (PDF) for each portal, served from public/manual/. Built by scripts/manual/build.cjs.
 * Undefined for an academy that has no manuals yet (the tour then offers none).
 */
export const manualHref = (portal: TourKey) =>
  BRAND.manualPrefix ? `/manual/${BRAND.manualPrefix}-${portal}-manual.pdf` : undefined;
