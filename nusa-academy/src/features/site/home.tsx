import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { JOURNEY_STAGES } from "@/components/brand/stages";
import { ButtonLink } from "@/components/ui/button";
import { addDays, dayLabel } from "@/features/booking/time";
import { minutesLabel } from "@/features/programmes/constants";
import { academyName } from "@/lib/academy";
import { BRAND } from "@/lib/brand";
import { freeTimes, mainProgramme, weekAhead, type Site, type SiteProgramme } from "./data";
import { Faq, faqItems } from "./faq";
import { Flight } from "./flight";
import { hasPrices, hoursText, waLink } from "./format";
import { siteUrl } from "./url";
import { CoachGrid, Hours, JsonLd, LessonRow, PackageCard, Section, WRAP, textLink } from "./parts";
import { TeeSheet, type SheetDay } from "./tee-sheet";
import { bookHref, groupTimes, longDay, sampleDay } from "./times";
import drillShot from "../../../public/site/app-drill.webp";
import noteShot from "../../../public/site/app-note.webp";
import milestoneShot from "../../../public/site/app-milestones.webp";

const STAGE_DETAILS: Record<string, string> = {
  nurture: "Your coach listens first: where your game is today, what you want from it, and how you like to learn.",
  understand: "You look at your swing and your whole game together, until you know why the ball does what it does.",
  strengthen: "Drills chosen for you and practice you log between lessons, until the change holds.",
  achieve: "You take it to the course. Each milestone goes on your record, and you set the next one.",
};

export async function HomePage({ site }: { site: Site }) {
  const programme = mainProgramme(site);
  const canShowTimes = programme !== null && site.coaches.length > 0;
  const juniors = site.programmes.some((p) => p.audience !== "adult");
  const packages = site.packages.slice(0, 3);
  const { whatsapp } = site.settings;
  return (
    <>
      <JsonLd data={await academyData(site)} />
      <div className="bg-ink text-white">
        <div className={`${WRAP} grid items-center gap-x-14 gap-y-10 pb-16 pt-8 lg:min-h-[38rem] lg:grid-cols-[1.15fr_1fr] lg:pb-20 lg:pt-10`}>
          <div>
            <h1 className="text-[clamp(2.75rem,6.2vw,5.1rem)] font-semibold leading-[0.98] tracking-[-0.04em] text-balance">Golf coaching with a plan you can follow.</h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-pretty text-silver sm:text-xl">
              Choose a coach, a place and a free time. After each lesson, your coach&apos;s notes and drills are waiting in your account.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
              <ButtonLink href={canShowTimes ? "/times" : "/book"} variant="silver" size="lg">
                {canShowTimes ? "See all free times" : "Book a lesson"}
              </ButtonLink>
              {whatsapp && (
                <a href={waLink(whatsapp, "Hi, I have a question about golf lessons.")} className="font-medium underline decoration-silver/50 underline-offset-4 hover:decoration-white">
                  Ask us on WhatsApp
                </a>
              )}
            </div>
          </div>
          <div className="min-w-0 rounded-2xl bg-white text-ink">
            {canShowTimes ? (
              <Suspense fallback={<SheetFallback programme={programme} />}>
                <HomeTimes site={site} programme={programme} />
              </Suspense>
            ) : (
              <HowToBook site={site} />
            )}
          </div>
        </div>

        <div className={`${WRAP} pb-20 pt-4 sm:pb-28 lg:pt-10`}>
          <h2 className="max-w-2xl text-[1.9rem] font-semibold leading-[1.1] tracking-[-0.025em] text-balance sm:text-4xl">The {BRAND.journey}, from first swing to first goal</h2>
          <p className="mt-3 max-w-2xl text-[1.05rem] leading-relaxed text-pretty text-silver">Every golfer moves through the same four stages, at their own pace. You and your coach always know which one you are in.</p>
          <div className="mt-6 lg:mt-2">
            <Flight stages={JOURNEY_STAGES} details={STAGE_DETAILS} />
          </div>
        </div>
      </div>

      <Section
        title="Leave the range knowing what to work on"
        intro={`Your coach writes up each lesson in your ${BRAND.short} account. These are screens from the app, with an example student.`}
      >
        <div className="grid items-start gap-x-8 gap-y-12 md:grid-cols-2 lg:grid-cols-[1.15fr_1fr_1fr]">
          <AppShot src={noteShot} alt="A lesson note: objectives, what the coach saw, technical feedback, and what to practise before the next lesson" title="Notes you can reread" text="What your coach saw, the one thing to change, and what to practise before next time." />
          <AppShot src={drillShot} alt="A putting drill from the coach with its target and practice log" title="Drills with a target" text="Your coach picks them. You log your practice, and your coach sees it before the next lesson." />
          <AppShot src={milestoneShot} alt="The four journey stages with milestones reached and still open" title="Milestones you can count" text="Clear goals with a date, ticked off one by one." />
        </div>
      </Section>

      {site.programmes.length > 0 && (
        <Section className="bg-white" title={hasPrices(site) ? "Lessons and prices" : "Lessons"} action={<Link href="/lessons" className={textLink}>{packages.length > 0 ? "All lessons and packages" : "All lessons"}</Link>}>
          <ul>
            {site.programmes.slice(0, 6).map((p) => (
              <LessonRow key={p.id} p={p} href={`/lessons#${p.slug}`} />
            ))}
          </ul>
          {packages.length > 0 && (
            <>
              <h3 className="mt-14 text-2xl font-semibold tracking-tight">Packages</h3>
              <ul className="mt-5 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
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
        <div className="bg-ink py-16 text-white sm:py-24">
          <div className={`${WRAP} grid gap-x-16 gap-y-8 lg:grid-cols-2`}>
            <div>
              <h2 className="max-w-md text-[1.9rem] font-semibold leading-[1.1] tracking-[-0.025em] text-balance sm:text-4xl">For parents of junior golfers</h2>
              <ButtonLink href="/signup?as=parent" variant="silver" size="lg" className="mt-7">
                Create a parent account
              </ButtonLink>
            </div>
            <ul className="divide-y divide-steel text-[1.05rem] leading-relaxed text-silver [&>li:first-child]:pt-0 [&>li]:py-5 [&_strong]:font-semibold [&_strong]:text-white">
              <li><strong>One account for the family.</strong> Book, pay and see every child&apos;s lessons in one place.</li>
              <li><strong>You see what the coach sees.</strong> Lesson notes, drills and milestones come to you as well.</li>
              <li><strong>No filming without your yes.</strong> Swing videos of a junior need your separate consent, and you can withdraw it at any time.</li>
            </ul>
          </div>
        </div>
      )}

      {site.locations.length > 0 && (
        <Section className="bg-white" title={site.locations.length === 1 ? "Where we coach" : `${site.locations.length} places to learn`}>
          <ul className="grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {site.locations.map((l) => (
              <li key={l.id} className="border-t border-silver-light pt-5">
                <h3 className="text-xl font-semibold tracking-tight">
                  <Link href={`/locations/${l.slug}`} className="underline decoration-transparent decoration-1 underline-offset-4 hover:decoration-silver">{l.name}</Link>
                </h3>
                <p className="mb-4 mt-1 text-slate">{l.city === l.state || l.state.includes(l.city) ? l.city : `${l.city}, ${l.state}`}</p>
                <Hours l={l} />
                <a href={l.mapUrl} rel="noopener" className={`${textLink} mt-4 inline-block`}>Open in Google Maps</a>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Before you book">
        <Faq site={site} />
        {whatsapp && (
          <p className="mt-6 text-[1.05rem] text-slate">
            Something else? <a className={`${textLink} text-ink`} href={waLink(whatsapp, "Hi, I have a question about golf lessons.")}>Ask us on WhatsApp</a>.
          </p>
        )}
      </Section>
    </>
  );
}

function AppShot({ src, alt, title, text }: { src: typeof noteShot; alt: string; title: string; text: string }) {
  return (
    <figure>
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
    <div className="flex items-baseline justify-between gap-4 border-b border-mist px-5 py-4">
      <h2 className="text-lg font-semibold tracking-tight">Free this week</h2>
      <p className="min-w-0 truncate text-sm text-slate">{programme.name}, {minutesLabel(programme.minutes)}</p>
    </div>
  );
}

function SheetFallback({ programme }: { programme: SiteProgramme }) {
  return (
    <div className="min-h-[30.6rem]" aria-busy="true">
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
          <p className="text-[1.05rem]">{times === null ? "Free times can't be shown right now." : "Every lesson in the next seven days is taken."}</p>
          <p className="mt-2 text-slate">{times === null ? "You can still book in your account." : "Later weeks and other lessons may be free."}</p>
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
    const rows = sampleDay(all, 4);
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

/** Shown instead of the tee sheet while no coach is on the website. */
function HowToBook({ site }: { site: Site }) {
  return (
    <div className="p-6 sm:p-8">
      <h2 className="text-lg font-semibold tracking-tight">Booking takes three steps</h2>
      <ol className="mt-5 space-y-5">
        {[
          ["Create your account", "Free, for yourself or for your children."],
          ["Choose a lesson and a free time", `From ${hoursText(site.settings.leadHours)} to ${site.settings.advanceDays} days ahead.`],
          ["Turn up and play", "Your lesson is in your calendar, with a reminder before it starts."],
        ].map(([t, d], i) => (
          <li key={t} className="flex gap-4">
            <span className="w-5 shrink-0 text-lg font-semibold tabular-nums">{i + 1}</span>
            <span>
              <span className="block font-medium">{t}</span>
              <span className="block text-slate">{d}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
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
        logo: `${base}${BRAND.iconDir}/icon-512.png`,
        ...(site.settings.email ? { email: site.settings.email } : {}),
        ...(site.settings.social.length ? { sameAs: site.settings.social.map((s) => s.url) } : {}),
      },
      { "@type": "FAQPage", mainEntity: faqItems(site).map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    ],
  };
}
