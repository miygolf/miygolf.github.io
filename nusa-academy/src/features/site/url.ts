import "server-only";
import { headers } from "next/headers";
import { SITE_URL } from "@/lib/env";

/**
 * The website's own address for search engines and link previews. The same as
 * SITE_URL, except when that address forwards to its "www." twin: then the page
 * is being served from "www." and says so. No other host name is accepted.
 */
export async function siteUrl(): Promise<string> {
  const { protocol, host } = new URL(SITE_URL);
  return (await headers()).get("host") === `www.${host}` ? `${protocol}//www.${host}` : SITE_URL;
}
