import type { TourKey } from "./steps";

/** The user manual (PDF) for each portal, served from public/manual/. Built by scripts/manual/build.cjs. */
export const manualHref = (portal: TourKey) => `/manual/nusa-golf-${portal}-manual.pdf`;
