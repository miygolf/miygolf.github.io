import "server-only";
import type { Metadata } from "next";
import { academyName } from "@/lib/academy";
import { BRAND } from "@/lib/brand";
import { getSiteOrNull } from "./data";
import { hasPrices, hasTimes, listText } from "./format";
import { placeNames } from "./frame";
import { siteUrl } from "./url";

/** Title, description, link preview and "may be listed by search engines" for a public page. */
export async function siteMetadata({ path, title, description }: { path: string; title?: string; description?: string }): Promise<Metadata> {
  const [site, name] = await Promise.all([getSiteOrNull(), academyName()]);
  if (!site) return {};
  const where = placeNames(site);
  const homeTitle = `${name}: golf lessons${where ? ` in ${where}` : ""}`;
  // Only what the website really shows today.
  const see = listText([hasTimes(site) && "free lesson times", site.coaches.length > 0 && "coaches", hasPrices(site) && "prices"].filter((x) => typeof x === "string"));
  const text = description ?? `Golf lessons${where ? ` in ${where}` : ""}, from your first swing. ${see ? `See ${see}, and book online.` : "See the lessons and places, and book online."}`;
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
