import "server-only";
import type { Metadata } from "next";
import { academyName } from "@/lib/academy";
import { BRAND } from "@/lib/brand";
import { getSite } from "./data";
import { placeNames } from "./frame";
import { siteUrl } from "./url";

/** Title, description, link preview and "may be listed by search engines" for a public page. */
export async function siteMetadata({ path, title, description }: { path: string; title?: string; description?: string }): Promise<Metadata> {
  const [site, name] = await Promise.all([getSite(), academyName()]);
  if (!site) return {};
  const where = placeNames(site);
  const homeTitle = `${name}: golf lessons${where ? ` in ${where}` : ""}`;
  const text = description ?? `Golf coaching${where ? ` in ${where}` : ""} with a plan you can follow. See free lesson times, coaches and prices, and book online.`;
  return {
    metadataBase: new URL(await siteUrl()),
    title: title ?? { absolute: homeTitle },
    description: text.length > 180 ? `${text.slice(0, 177).trimEnd()}…` : text,
    alternates: { canonical: path },
    robots: { index: true, follow: true },
    openGraph: {
      type: "website", siteName: name, url: path, title: title ? `${title} · ${name}` : homeTitle, description: text, locale: "en_MY",
      images: [{ url: `/site/${BRAND.id}-share.png`, width: 1200, height: 630, alt: name }],
    },
    twitter: { card: "summary_large_image" },
  };
}
