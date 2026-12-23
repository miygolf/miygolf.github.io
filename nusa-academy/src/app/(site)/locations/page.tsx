import Link from "next/link";
import { notFound } from "next/navigation";
import { getSite } from "@/features/site/data";
import { placeNames } from "@/features/site/frame";
import { siteMetadata } from "@/features/site/metadata";
import { Hours, PageTitle, WRAP, textLink } from "@/features/site/parts";

export async function generateMetadata() {
  const site = await getSite();
  return siteMetadata({ path: "/locations", title: "Locations", description: site ? `Where we coach golf: ${site.locations.map((l) => l.name).join(", ")}. Addresses, opening hours and maps.` : undefined });
}

export default async function Page() {
  const site = await getSite();
  if (!site || site.locations.length === 0) notFound();
  return (
    <>
      <PageTitle title="Locations" intro={`Lessons in ${placeNames(site)}.`} />
      <ul className={`${WRAP} py-4 sm:py-8`}>
        {site.locations.map((l) => (
          <li key={l.id} className="grid gap-x-12 gap-y-5 border-b border-silver-light py-9 last:border-0 md:grid-cols-[1.3fr_1fr]">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">
                <Link href={`/locations/${l.slug}`} className="underline decoration-transparent decoration-1 underline-offset-4 hover:decoration-silver">{l.name}</Link>
              </h2>
              <address className="mt-2 text-[1.05rem] not-italic text-slate">{l.address.join(", ")}</address>
              {l.description && <p className="mt-3 max-w-prose text-pretty">{l.description}</p>}
              <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
                <Link href={`/locations/${l.slug}`} className={textLink}>Coaches and lessons here</Link>
                <a href={l.mapUrl} rel="noopener" className={textLink}>Open in Google Maps</a>
              </p>
            </div>
            <Hours l={l} />
          </li>
        ))}
      </ul>
    </>
  );
}
