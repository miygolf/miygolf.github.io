import type { MetadataRoute } from "next";
import { getSite } from "@/features/site/data";
import { siteLinks } from "@/features/site/frame";
import { SITE_URL } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = await getSite();
  if (!site) return [];
  const paths = ["/", ...siteLinks(site).map((l) => l.href), ...site.coaches.map((c) => `/coaches/${c.slug}`), ...site.locations.map((l) => `/locations/${l.slug}`), "/privacy"];
  return paths.map((p) => ({ url: `${SITE_URL}${p === "/" ? "" : p}` }));
}
