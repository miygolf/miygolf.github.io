import { notFound } from "next/navigation";
import { getSite } from "@/features/site/data";
import { placeNames } from "@/features/site/frame";
import { siteMetadata } from "@/features/site/metadata";
import { CoachGrid, PageTitle, WRAP } from "@/features/site/parts";

export const generateMetadata = () => siteMetadata({ path: "/coaches", title: "Coaches", description: "Meet the golf coaches: what they teach, where they teach, and when they are free." });

export default async function Page() {
  const site = await getSite();
  if (!site || site.coaches.length === 0) notFound();
  return (
    <>
      <PageTitle title="Coaches" intro={`Who you can learn with${placeNames(site) ? ` in ${placeNames(site)}` : ""}. Open a coach to see their prices and next free times.`} />
      <div className={`${WRAP} py-12 sm:py-16`}>
        <CoachGrid site={site} coaches={site.coaches} heading="h2" />
      </div>
    </>
  );
}
