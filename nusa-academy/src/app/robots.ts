import type { MetadataRoute } from "next";
import { getSite } from "@/features/site/data";
import { SITE_URL } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Search engines may read the public pages; everything behind the sign-in stays out. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  if (!(await getSite())) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/manager", "/coach/", "/student", "/parent", "/account", "/api/", "/auth", "/book", "/receipts", "/statements", "/notifications"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
