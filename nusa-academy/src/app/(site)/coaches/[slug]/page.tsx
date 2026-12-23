import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ButtonLink } from "@/components/ui/button";
import { addDays } from "@/features/booking/time";
import { minutesLabel } from "@/features/programmes/constants";
import { freeTimes, getSite, weekAhead, type Site, type SiteCoach, type SiteProgramme } from "@/features/site/data";
import { isBundle, lengthText, rm } from "@/features/site/format";
import { siteMetadata } from "@/features/site/metadata";
import { AskButton, CoachPhoto, JsonLd, WRAP, textLink } from "@/features/site/parts";
import { bookHref, groupTimes, longDay } from "@/features/site/times";
import { siteUrl } from "@/features/site/url";

type Props = { params: Promise<{ slug: string }> };

async function find(params: Props["params"]) {
  const { slug } = await params;
  const site = await getSite();
  const coach = site?.coaches.find((c) => c.slug === slug);
  return site && coach ? { site, coach } : null;
}

export async function generateMetadata({ params }: Props) {
  const f = await find(params);
  if (!f) return {};
  const { coach } = f;
  return siteMetadata({
    path: `/coaches/${coach.slug}`,
    title: `${coach.name}, ${coach.title ?? "golf coach"}`,
    description: coach.bio ?? `Golf lessons with ${coach.name}${coach.specialties.length ? `: ${coach.specialties.join(", ")}` : ""}. See lessons and free times.`,
  });
}

/** Lessons this coach can give: offered at a place they teach. */
const lessonsOf = (site: Site, c: SiteCoach) => site.programmes.filter((p) => p.locationIds.some((id) => c.locationIds.includes(id)));
/** The coach's own price (1-to-1 lessons), else the lesson's normal one. */
const priceOf = (c: SiteCoach, p: SiteProgramme) => (p.max === 1 ? c.prices[p.id] : undefined) ?? p.normalPrice;

export default async function Page({ params }: Props) {
  const f = await find(params);
  if (!f) notFound();
  const { site, coach } = f;
  const url = await siteUrl();
  const lessons = lessonsOf(site, coach);
  const main = lessons.find((p) => p.category === "private" && !isBundle(p)) ?? lessons[0];
  const places = coach.locationIds.map((id) => site.locations.find((l) => l.id === id)!);
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org", "@type": "Person", name: coach.name, jobTitle: coach.title ?? "Golf coach", url: `${url}/coaches/${coach.slug}`,
          ...(coach.photo ? { image: `${url}${coach.photo}` } : {}), worksFor: { "@id": `${url}/#academy` },
        }}
      />
      <div className="bg-ink pb-12 pt-6 text-white sm:pb-16 sm:pt-10">
        <div className={`${WRAP} grid items-end gap-x-12 gap-y-7 ${coach.photo ? "sm:grid-cols-[minmax(12rem,18rem)_1fr]" : ""}`}>
          {coach.photo && <CoachPhoto coach={coach} eager className="max-w-[18rem] rounded-2xl" />}
          <div>
            <h1 className="text-[2.6rem] font-semibold leading-[1] tracking-[-0.035em] text-balance sm:text-6xl">{coach.name}</h1>
            {coach.title && <p className="mt-3 text-xl text-silver">{coach.title}</p>}
            {coach.specialties.length > 0 && <p className="mt-5 max-w-xl text-lg">{coach.specialties.join(", ")}</p>}
            <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink href={main ? `/times?lesson=${main.slug}&coach=${coach.slug}` : "/book"} variant="silver" size="lg">
              See free times
            </ButtonLink>
            <AskButton site={site} about={`lessons with ${coach.name}`} />
            </div>
          </div>
        </div>
      </div>
      <div className={`${WRAP} grid gap-x-16 gap-y-12 py-12 sm:py-16 lg:grid-cols-[1.25fr_1fr]`}>
        <div className="space-y-12">
          {(coach.bio || coach.certifications) && (
            <section>
              <h2 className="text-2xl font-semibold tracking-tight">About</h2>
              {coach.bio && <p className="mt-3 max-w-prose whitespace-pre-line text-[1.05rem] leading-relaxed text-pretty">{coach.bio}</p>}
              {coach.certifications && (
                <p className="mt-4 max-w-prose text-[1.05rem] leading-relaxed text-pretty"><span className="font-semibold">Certifications: </span>{coach.certifications}</p>
              )}
            </section>
          )}
          {lessons.length > 0 && (
            <section>
              <h2 className="text-2xl font-semibold tracking-tight">Lessons with {coach.name.split(" ")[0]}</h2>
              <ul className="mt-4 border-b border-silver-light">
                {lessons.map((p) => {
                  const price = priceOf(coach, p);
                  return (
                    <li key={p.id} className="flex items-baseline justify-between gap-4 border-t border-silver-light py-3.5">
                      <span>
                        <Link href={`/times?lesson=${p.slug}&coach=${coach.slug}`} className={textLink}>{p.name}</Link>
                        <span className="block text-[0.95rem] text-slate">{lengthText(p)}</span>
                      </span>
                      {price !== null && <span className="font-semibold tabular-nums">{rm(price)}</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {places.length > 0 && (
            <section>
              <h2 className="text-2xl font-semibold tracking-tight">Teaches at</h2>
              <ul className="mt-3 space-y-2 text-[1.05rem]">
                {places.map((l) => (
                  <li key={l.id}><Link href={`/locations/${l.slug}`} className={textLink}>{l.name}</Link>{!l.name.includes(l.city) && <span className="text-slate">, {l.city}</span>}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
        {main && (
          <section className="h-fit rounded-2xl border border-silver-light bg-white p-6">
            <h2 className="text-xl font-semibold tracking-tight">Next free times</h2>
            <p className="mt-1 text-slate">{main.name}, {minutesLabel(main.minutes)}</p>
            <Suspense fallback={<p className="mt-5 min-h-60 text-slate">Looking up free times…</p>}>
              <Next site={site} coach={coach} programme={main} />
            </Suspense>
          </section>
        )}
      </div>
    </>
  );
}

async function Next({ site, coach, programme }: { site: Site; coach: SiteCoach; programme: SiteProgramme }) {
  const { from } = weekAhead();
  const times = await freeTimes(site, { programmeId: programme.id, from, to: addDays(from, 13), coachId: coach.id });
  const slots = groupTimes(site, times ?? []);
  const days = [...new Set(slots.map((s) => s.ymd))].slice(0, 4);
  if (days.length === 0) return <p className="mt-5">{times === null ? "Free times can't be shown right now." : "Nothing free in the next two weeks."}</p>;
  return (
    <div className="mt-5 space-y-5">
      {days.map((d) => (
        <div key={d}>
          <h3 className="text-sm font-medium text-slate">{longDay(d)}</h3>
          <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(5.4rem,1fr))] gap-2">
            {slots.filter((s) => s.ymd === d).slice(0, 8).map((s) => (
              <li key={s.at}>
                <Link
                  href={bookHref({ programme: programme.id, coach: coach.id, location: s.places.length === 1 ? s.places[0]!.id : undefined, at: s.at })}
                  prefetch={false}
                  className="flex h-11 items-center justify-center rounded-xl border border-silver-light font-semibold tabular-nums hover:border-ink"
                >
                  {s.time}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <Link href={`/times?lesson=${programme.slug}&coach=${coach.slug}`} className={`${textLink} inline-block`}>All free times</Link>
    </div>
  );
}
