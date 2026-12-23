import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { JOURNEY_STAGES } from "@/components/brand/stages";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { addDays, dayLabel } from "@/features/booking/time";
import { minutesLabel } from "@/features/programmes/constants";
import { academyName } from "@/lib/academy";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { freeTimes, mainProgramme, weekAhead, type Site, type SiteProgramme } from "./data";
import { Faq, faqItems } from "./faq";
import { Flight } from "./flight";
import { groupSize, hasPrices, hasTimes, isBundle, lessonDays, listText, priceText, waLink } from "./format";
import { placeNames } from "./frame";
import { siteUrl } from "./url";
import { AskButton, CoachGrid, JsonLd, LessonRow, PackageCard, Section, WRAP, textLink } from "./parts";
import { Range } from "./range";
import { TeeSheet, type SheetDay } from "./tee-sheet";
import { bookHref, groupTimes, longDay, sampleDay } from "./times";
import drillShot from "../../../public/site/app-drill.webp";
import noteShot from "../../../public/site/app-note.webp";

const STAGE_DETAILS: Record<string, string> = {
  nurture: "Your coach finds out where your game is and what you want from it.",
  understand: "You learn why the ball does what it does.",
  strengthen: "Drills and practice between lessons, until the change holds.",
  achieve: "You take it to the course, then set the next goal.",
};

/** "One-to-one and group coaching for adults and juniors", from the lessons on the website. */
function whoFor(site: Site) {
  const lessons = site.programmes.filter((p) => !isBundle(p));
  const single = lessons.some((p) => groupSize(p) === "One to one");
  const group = lessons.some((p) => groupSize(p) !== "One to one");
  const kind = single && group ? "One-to-one and group coaching" : group ? "Group coaching" : single ? "One-to-one coaching" : "Golf coaching";
  const adults = lessons.some((p) => p.audience !== "junior");
  const juniors = lessons.some((p) => p.audience !== "adult");
  return `${kind}${adults && juniors ? " for adults and juniors" : juniors ? " for juniors" : adults ? " for adults" : ""}`;
}

export async function HomePage({ site }: { site: Site }) {
  const programme = mainProgramme(site);
  const canShowTimes = programme !== null && hasTimes(site);
  const juniors = site.programmes.some((p) => p.audience !== "adult");
  const packages = site.packages.slice(0, 3);
  const { whatsapp } = site.settings;
  const where = placeNames(site, 4);
  const from = programme?.price ? priceText(programme.price) : null;
  return (
    <>
      <JsonLd data={await academyData(site)} />
      <div className="relative bg-ink text-white">
        {/* Phones: the picture sits under the words, with the free times laid over its lower edge. Wide screens: it fills the right side. */}
        <div className={`${WRAP} relative z-10 pt-7 lg:grid lg:min-h-[36rem] lg:grid-cols-[1.05fr_1fr] lg:items-center lg:pb-28 lg:pt-6`}>
          <div>
            <h1 className={cn("font-semibold leading-[1] tracking-[-0.04em] text-balance", where.length > 34 ? "text-[clamp(2.35rem,4.6vw,4rem)]" : "text-[clamp(2.6rem,5.6vw,4.7rem)]")}>
              Golf lessons{where && ` in ${where}`}
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-snug text-pretty text-silver sm:text-xl">
              {whoFor(site)}, from your first swing. Your coach&apos;s notes and drills stay in your account, so you know what to practise.
            </p>
            {from && programme && (
              <p className="mt-4 text-lg font-medium">
                {programme.name} {from}<span className="font-normal text-silver"> for {minutesLabel(programme.minutes)}</span>
              </p>
            )}
            <div className="mt-6 grid gap-3 sm:flex sm:flex-wrap">
              {canShowTimes ? (
                <ButtonLink href="/times" variant="silver" size="lg">See free times</ButtonLink>
              ) : site.programmes.length > 0 ? (
                <ButtonLink href="/lessons" variant={whatsapp ? "ghost" : "silver"} size="lg" className={whatsapp ? OUTLINE : undefined}>Choose a lesson</ButtonLink>
              ) : null}
              {whatsapp && (
                <a href={waLink(whatsapp, "Hi, I have a question about golf lessons.")} className={cn(canShowTimes ? buttonClass("ghost", "lg", OUTLINE) : buttonClass("silver", "lg"), !canShowTimes && "order-first")}>
                  Ask on WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>
        <div className="relative mt-8 h-64 overflow-hidden sm:h-80 lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:h-auto lg:w-[56%]">
          {site.homePhoto ? (
            <Image src={site.homePhoto} alt="" fill priority sizes="(min-width: 1024px) 56vw, 100vw" className="object-cover" />
          ) : (
            <Range className="absolute inset-0 h-full w-full" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-ink via-transparent via-25% to-transparent lg:bg-gradient-to-r lg:via-30%" />
        </div>
      </div>

      {canShowTimes && (
        <div className="bg-white">
          <div className={`${WRAP} relative z-10`}>
            <div className="-mt-14 rounded-2xl border border-silver-light bg-white shadow-[0_18px_40px_-16px_rgb(10_10_11/0.35)] lg:-mt-20">
              <Suspense fallback={<SheetFallback programme={programme} />}>
                <HomeTimes site={site} programme={programme} />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {site.programmes.length > 0 && (
        <Section className="bg-white" title={hasPrices(site) ? "Lessons and prices" : "Lessons"} action={<Link href="/lessons" className={textLink}>{packages.length > 0 ? "All lessons and packages" : "Compare the lessons"}</Link>}>
          <ul>
            {site.programmes.slice(0, 6).map((p) => (
              <LessonRow key={p.id} p={p} href={`/lessons#${p.slug}`} />
            ))}
          </ul>
          {packages.length > 0 && (
            <>
              <h3 className="mt-14 text-2xl font-semibold tracking-tight">Packages</h3>
              <ul tabIndex={0} aria-label="Packages" className="-mx-5 mt-5 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:px-0 lg:grid-cols-3 [&>li]:w-[82%] [&>li]:shrink-0 [&>li]:snap-start sm:[&>li]:w-auto">
                {packages.map((k) => (
                  <PackageCard key={k.id} k={k} />
                ))}
              </ul>
            </>
          )}
        </Section>
      )}

      {site.coaches.length > 0 && (
        <Section title={site.coaches.length === 1 ? "Your coach" : "Meet the coaches"} action={site.coaches.length > 4 ? <Link href="/coaches" className={textLink}>All {site.coaches.length} coaches</Link> : undefined}>
          <CoachGrid site={site} coaches={site.coaches.slice(0, 4)} />
        </Section>
      )}

      {juniors && (
        <div className="bg-turf py-14 text-white sm:py-20">
          <div className={`${WRAP} grid gap-x-16 gap-y-8 lg:grid-cols-2`}>
            <div>
              <h2 className="max-w-md text-[1.9rem] font-semibold leading-[1.1] tracking-[-0.025em] text-balance sm:text-4xl">For parents of junior golfers</h2>
              <ButtonLink href="/signup?as=parent" variant="silver" size="lg" className="mt-7">
                Create a parent account
              </ButtonLink>
            </div>
            <ul className="divide-y divide-white/20 text-[1.05rem] leading-relaxed text-[#d5e5d8] [&>li:first-child]:pt-0 [&>li]:py-5 [&_strong]:font-semibold [&_strong]:text-white">
              <li><strong>One account for the family.</strong> Book, pay and see every child&apos;s lessons in one place.</li>
              <li><strong>You see what the coach writes.</strong> Lesson notes, drills and milestones come to you as well.</li>
              <li><strong>No filming without your yes.</strong> Swing videos of a junior need your separate consent, and you can withdraw it at any time.</li>
            </ul>
          </div>
        </div>
      )}

      <Section
        className="overflow-hidden"
        title="Leave the range knowing what to work on"
        intro={`Your coach can write up a lesson and set drills in your ${BRAND.short} account. These are screens from the app, with example entries.`}
      >
        <div tabIndex={0} role="group" aria-label="Screens from the app" className="-mx-5 flex snap-x snap-mandatory scroll-px-5 items-start gap-4 overflow-x-auto px-5 pb-8 [scrollbar-width:none] sm:-mx-8 sm:scroll-px-8 sm:px-8 md:mx-0 md:grid md:grid-cols-2 md:gap-x-10 md:overflow-visible md:px-0 lg:max-w-4xl">
          <AppShot src={noteShot} alt="A lesson note: objectives, what the coach saw, technical feedback, and what to practise before the next lesson" title="Notes you can reread" text="What your coach saw, and what to practise before next time." />
          <AppShot src={drillShot} alt="A putting drill from the coach with its target and practice log" title="Drills with a target" text="You log your practice, and your coach sees it." />
        </div>
      </Section>

      <div className="bg-ink pb-14 pt-14 text-white sm:pb-20 sm:pt-20">
        <div className={WRAP}>
          <h2 className="max-w-2xl text-[1.9rem] font-semibold leading-[1.1] tracking-[-0.025em] text-balance sm:text-4xl">The {BRAND.journey}, from first swing to first goal</h2>
          <div className="mt-4 lg:mt-0">
            <Flight stages={JOURNEY_STAGES} details={STAGE_DETAILS} />
          </div>
        </div>
      </div>

      {site.locations.length > 0 && (
        <Section className="bg-white" title={site.locations.length === 1 ? "Where we coach" : `${site.locations.length} places to learn`}>
          <ul className="grid sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3">
            {site.locations.map((l) => (
              <li key={l.id} className="border-t border-silver-light">
                <Link href={`/locations/${l.slug}`} className="group block py-5">
                  <h3 className="text-xl font-semibold tracking-tight underline decoration-transparent decoration-1 underline-offset-4 group-hover:decoration-silver">{l.name}</h3>
                  <p className="mt-1 text-slate">{l.city === l.state || l.state.includes(l.city) ? l.city : `${l.city}, ${l.state}`}</p>
                  {l.hours.length > 0 && <p className="mt-1">Lessons {lessonDays(l)}</p>}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Before you book">
        <Faq site={site} />
        <AskButton site={site} className="mt-8" />
      </Section>
    </>
  );
}

const OUTLINE = "border border-silver/60 text-white hover:border-white hover:bg-white/10";

function AppShot({ src, alt, title, text }: { src: typeof noteShot; alt: string; title: string; text: string }) {
  return (
    <figure className="w-[82%] shrink-0 snap-start sm:w-[24rem] md:w-auto">
      <Image src={src} alt={alt} sizes="(min-width: 1024px) 26rem, (min-width: 768px) 45vw, 92vw" className="h-auto w-full rounded-2xl shadow-[0_1px_2px_rgb(10_10_11/0.06),0_18px_40px_-12px_rgb(10_10_11/0.18)]" />
      <figcaption className="mt-5">
        <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
        <p className="mt-1 text-pretty text-slate">{text}</p>
      </figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------- tee sheet
function SheetHead({ programme }: { programme: SiteProgramme }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-mist px-5 py-4">
      <h2 className="text-lg font-semibold tracking-tight">Free this week</h2>
      <p className="text-sm text-slate">{programme.name}, {minutesLabel(programme.minutes)}{programme.price && `, ${priceText(programme.price)}`}</p>
    </div>
  );
}

function SheetFallback({ programme }: { programme: SiteProgramme }) {
  return (
    <div className="min-h-[27rem] lg:min-h-[19rem]" aria-busy="true">
      <SheetHead programme={programme} />
      <p className="px-5 py-6 text-slate">Looking up free times…</p>
    </div>
  );
}

async function HomeTimes({ site, programme }: { site: Site; programme: SiteProgramme }) {
  const week = weekAhead();
  const times = await freeTimes(site, { programmeId: programme.id, ...week });
  const slots = groupTimes(site, times ?? []);
  const moreHref = `/times?lesson=${programme.slug}`;
  if (slots.length === 0) {
    return (
      <div>
        <SheetHead programme={programme} />
        <div className="px-5 py-6">
          <p className="text-[1.05rem]">{times === null ? "Free times can't be shown right now." : "No free times in the next seven days."}</p>
          <p className="mt-2 text-slate">{times === null ? "You can still book in your account." : "Later weeks, or another lesson, may have some."}</p>
          <ButtonLink href={times === null ? "/book" : `${moreHref}&date=${addDays(week.to, 1)}`} className="mt-5">
            {times === null ? "Book a lesson" : "Look at next week"}
          </ButtonLink>
        </div>
      </div>
    );
  }
  const days: SheetDay[] = Array.from({ length: 7 }, (_, i) => {
    const ymd = addDays(week.from, i);
    const all = slots.filter((s) => s.ymd === ymd);
    const rows = sampleDay(all, 6);
    return {
      ymd,
      label: i === 0 ? "Today" : dayLabel(ymd, { month: undefined }).replace(",", ""),
      long: longDay(ymd),
      more: all.length - rows.length,
      rows: rows.map((s) => ({
        key: `${s.at}${s.coach.id}`,
        time: s.time,
        coach: s.coach.name,
        place: s.places.map((p) => p.name).join(" or "),
        href: bookHref({ programme: programme.id, coach: s.coach.id, location: s.places.length === 1 ? s.places[0]!.id : undefined, at: s.at }),
        note: s.left !== null ? `${s.left} left` : null,
      })),
    };
  });
  return (
    <>
      <SheetHead programme={programme} />
      <TeeSheet days={days} moreHref={moreHref} />
    </>
  );
}

// ---------------------------------------------------------------- search engines
async function academyData(site: Site) {
  const base = await siteUrl();
  const name = await academyName();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SportsOrganization",
        "@id": `${base}/#academy`,
        name, url: base, sport: "Golf",
        ...(site.locations.length ? { areaServed: [...new Set(site.locations.map((l) => l.city))].map((c) => ({ "@type": "City", name: c })) } : {}),
        logo: `${base}${BRAND.iconDir}/icon-512.png`,
        ...(site.settings.email ? { email: site.settings.email } : {}),
        ...(site.settings.social.length ? { sameAs: site.settings.social.map((s) => s.url) } : {}),
      },
      { "@type": "FAQPage", mainEntity: faqItems(site).map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    ],
  };
}
