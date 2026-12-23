import { notFound } from "next/navigation";
import { getSite } from "@/features/site/data";
import { SiteFrame } from "@/features/site/frame";

/** The public pages. They do not exist where the website is off (another academy, the demo, or website.published). */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const site = await getSite();
  if (!site) notFound();
  return <SiteFrame site={site}>{children}</SiteFrame>;
}
