import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { getSite, mainProgramme, type SiteLocation } from "@/features/site/data";
import { bookable, isBundle, lessonDays, listText, priceText, waLink } from "@/features/site/format";
import { siteMetadata } from "@/features/site/metadata";
import { AskButton, CoachGrid, Hours, JsonLd, LessonRow, PageTitle, Section, WRAP, textLink } from "@/features/site/parts";
import { siteUrl } from "@/features/site/url";
import { academyName } from "@/lib/academy";

type Props = { params: Promise<{ slug: string }> };

async function find(params: Props["params"]) {
  const { slug } = await params;
  const site = await getSite();
  const place = site?.locations.find((l) => l.slug === slug);
  return site && place ? { site, place } : null;
}

export async function generateMetadata({ params }: Props) {
  const f = await find(params);
  if (!f) return {};
  const { site, place: l } = f;
  const lessons = site.programmes.filter((p) => p.locationIds.includes(l.id) && !isBundle(p)).map((p) => p.name);
  return siteMetadata({
    path: `/locations/${l.slug}`,
    title: `Golf lessons at ${l.name}`,
    description: `${l.description ?? `Golf lessons at ${l.name}, ${l.city}.`}${lessons.length ? ` ${listText(lessons.slice(0, 4))}.` : ""}${l.hours.length ? ` Lessons ${lessonDays(l)}.` : ""} ${l.address.join(", ")}.`,
  });
}

export default async function Page({ params }: Props) {
  const f = await find(params);
  if (!f) notFound();
  const { site, place: l } = f;
  const coaches = site.coaches.filter((c) => c.locationIds.includes(l.id));
  const lessons = site.programmes.filter((p) => p.locationIds.includes(l.id));
  const main = lessons.find((p) => p.id === mainProgramme(site)?.id) ?? lessons[0];
  return (
    <>
      <JsonLd data={placeData(l, await academyName(), await siteUrl())} />
      <PageTitle title={l.name} intro={l.description ?? undefined}>
        {/* Without lesson hours nothing can be booked here online, so nothing says it can. */}
        <div className="mt-6 flex flex-wrap gap-3 empty:hidden">
          {main && l.hours.length > 0 && (
            <ButtonLink href={coaches.length ? `/times?lesson=${main.slug}&location=${l.slug}` : `/book?location=${l.id}`} variant="silver" size="lg">
              {coaches.length ? "See free times here" : "Book here"}
            </ButtonLink>
          )}
          <AskButton site={site} about={`lessons at ${l.name}`} variant={l.hours.length > 0 ? "secondary" : "silver"} />
        </div>
        {l.hours.length === 0 && <p className="mt-5 max-w-xl text-lg text-silver">Lessons here are not open for online booking yet.</p>}
      </PageTitle>
      <div className={`${WRAP} grid gap-x-12 gap-y-10 py-12 sm:grid-cols-2 lg:grid-cols-3`}>
        <section>
          <h2 className="text-xl font-semibold tracking-tight">Getting here</h2>
          <address className="mt-3 text-[1.05rem] not-italic leading-relaxed">{l.address.map((a) => <span key={a} className="block">{a}</span>)}</address>
          <a href={l.mapUrl} rel="noopener" className={`${textLink} mt-3 inline-block`}>Open in Google Maps</a>
          {(l.phone || l.whatsapp) && (
            <p className="mt-4 flex flex-col items-start gap-2">
              {l.phone && <a href={`tel:${l.phone.replace(/[^+0-9]/g, "")}`} className={textLink}>{l.phone}</a>}
              {l.whatsapp && <a href={waLink(l.whatsapp, `Hi, I have a question about lessons at ${l.name}.`)} className={textLink}>WhatsApp</a>}
            </p>
          )}
        </section>
        {l.hours.length > 0 && (
          <section>
            <h2 className="mb-3 text-xl font-semibold tracking-tight">Lesson hours</h2>
            <Hours l={l} />
          </section>
        )}
        {l.facilities.length > 0 && (
          <section>
            <h2 className="text-xl font-semibold tracking-tight">What is here</h2>
            <ul className="mt-3 space-y-1 text-[1.05rem]">{l.facilities.map((x) => <li key={x.name}>{x.name}</li>)}</ul>
          </section>
        )}
      </div>
      {coaches.length > 0 && <Section className="bg-white" title="Coaches here"><CoachGrid site={site} coaches={coaches} /></Section>}
      {lessons.length > 0 && (
        <Section title="Lessons here">
          <ul>{lessons.map((p) => <LessonRow key={p.id} p={p} price={priceText(p.price)} href={coaches.length && l.hours.length > 0 && bookable(site, p) ? `/times?lesson=${p.slug}&location=${l.slug}` : `/lessons#${p.slug}`} />)}</ul>
        </Section>
      )}
    </>
  );
}

/** For search engines. No opening hours: ours are lesson hours, and the venue keeps its own. */
function placeData(l: SiteLocation, academy: string, base: string) {
  return {
    "@context": "https://schema.org", "@type": "SportsActivityLocation", name: `${academy}, ${l.name}`, url: `${base}/locations/${l.slug}`,
    parentOrganization: { "@id": `${base}/#academy` },
    address: { "@type": "PostalAddress", streetAddress: l.line1, addressLocality: l.city, addressRegion: l.state, ...(l.postcode ? { postalCode: l.postcode } : {}), addressCountry: "MY" },
    ...(l.phone ? { telephone: l.phone } : {}),
    ...(l.lat !== null && l.lng !== null ? { geo: { "@type": "GeoCoordinates", latitude: l.lat, longitude: l.lng } } : {}),
    hasMap: l.mapUrl,
  };
}
