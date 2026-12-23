import Link from "next/link";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { AUDIENCE_LABEL } from "@/features/programmes/constants";
import { getSite, mainProgramme, type Site, type SiteProgramme } from "@/features/site/data";
import { bookable, groupSize, hasPrices, hasTimes, isBundle, lengthText, priceText, rm } from "@/features/site/format";
import { siteMetadata } from "@/features/site/metadata";
import { AskButton, PackageCard, PageTitle, Section, WRAP } from "@/features/site/parts";

export async function generateMetadata() {
  const site = await getSite();
  const prices = Boolean(site && hasPrices(site));
  return siteMetadata({
    path: "/lessons",
    title: prices ? "Golf lessons and prices" : "Golf lessons",
    description: `Every golf lesson${site?.packages.length ? " and package" : ""} with its length, group size${prices ? ", places and price" : " and places"}. Book online.`,
  });
}

export default async function Page() {
  const site = await getSite();
  if (!site || site.programmes.length === 0) notFound();
  const main = mainProgramme(site);
  const buy = site.packages.length > 0 ? "Book one lesson at a time, or buy a package." : "Choose a lesson, then book it in your account.";
  return (
    <>
      <PageTitle title={hasPrices(site) ? "Lessons and prices" : "Lessons"} intro={main && site.programmes.length > 1 ? `${buy} Not sure which one? Start with ${main.name}.` : buy} />
      <div className={`${WRAP} py-6 sm:py-10`}>
        {site.programmes.map((p) => (
          <Lesson key={p.id} site={site} p={p} first={!main || main.id === p.id} />
        ))}
      </div>
      {site.packages.length > 0 && (
        <Section
          id="packages"
          className="bg-white"
          title="Packages"
          intro="Each lesson you attend uses one credit. You buy a package in your account."
          action={<ButtonLink href="/book?package=1" size="lg">Buy a package</ButtonLink>}
        >
          <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {site.packages.map((k) => (
              <PackageCard key={k.id} k={k} />
            ))}
          </ul>
          {site.packages.some((k) => k.price) && site.coaches.length > 1 && (
            <p className="mt-6 max-w-2xl text-slate">You can use a private-lesson package with any coach. If that coach charges more than the coach you bought it for, you pay the difference for that lesson.</p>
          )}
        </Section>
      )}
    </>
  );
}

function Lesson({ site, p, first }: { site: Site; p: SiteProgramme; first: boolean }) {
  const places = site.locations.filter((l) => p.locationIds.includes(l.id));
  const online = bookable(site, p);
  const own = p.max === 1 ? site.coaches.filter((c) => c.prices[p.id] !== undefined) : [];
  // Coaches' own prices are worth listing only when they differ.
  const list = new Set(own.map((c) => c.prices[p.id])).size > 1 ? own : [];
  return (
    <section id={p.slug} className="grid scroll-mt-20 gap-x-12 gap-y-5 border-b border-silver-light py-9 last:border-0 lg:grid-cols-[1fr_1.35fr_auto]">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{p.name}</h2>
        {p.price && <p className="mt-1 text-xl tabular-nums">{priceText(p.price)}{p.max > 1 && <span className="text-slate"> each</span>}</p>}
      </div>
      <div className="max-w-xl">
        {p.description && <p className="text-[1.05rem] leading-relaxed text-pretty">{p.description}</p>}
        <dl className="mt-3 grid grid-cols-[6rem_1fr] gap-y-1.5 [&_dt]:text-slate">
          <dt>Length</dt>
          <dd>{lengthText(p)}</dd>
          {!isBundle(p) && (<><dt>Group</dt><dd>{groupSize(p)}</dd></>)}
          <dt>For</dt>
          <dd>{AUDIENCE_LABEL[p.audience]}</dd>
          {places.length > 0 && (<><dt>Where</dt><dd>{places.length > 2 && places.length === site.locations.length ? <Link href="/locations" className="underline decoration-silver underline-offset-4">All {places.length} locations</Link> : places.map((l) => l.name).join(", ")}</dd></>)}
          {list.length > 0 && (<><dt>By coach</dt><dd>{list.map((c) => `${c.name} ${rm(c.prices[p.id]!)}`).join(", ")}</dd></>)}
        </dl>
      </div>
      <div className="flex flex-wrap items-center gap-3 lg:w-48 lg:flex-col lg:items-stretch">
        {online && (
          <ButtonLink variant={first ? "primary" : "secondary"} href={hasTimes(site) ? `/times?lesson=${p.slug}` : `/book?programme=${p.id}`} size="lg">{hasTimes(site) ? "See free times" : "Book this lesson"}</ButtonLink>
        )}
        <AskButton site={site} about={p.name} label="Ask on WhatsApp" />
        {!online && !site.settings.whatsapp && !site.settings.email && <p className="text-slate">Not open for online booking yet.</p>}
      </div>
    </section>
  );
}
