import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClass } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { addDays, dayLabel, isYmd, todayYmd } from "@/features/booking/time";
import { freeTimes, getSite, mainProgramme, type SiteCoach } from "@/features/site/data";
import { AutoForm } from "@/features/site/filters";
import { bookable, groupSize, hasTimes, hoursText, isBundle, lengthText, rm } from "@/features/site/format";
import { siteMetadata } from "@/features/site/metadata";
import { AskButton, PageTitle, WRAP, textLink } from "@/features/site/parts";
import { bookHref, groupTimes, longDay } from "@/features/site/times";
import { cn } from "@/lib/utils";

export const generateMetadata = () => siteMetadata({ path: "/times", title: "Free lesson times", description: "Live free times for golf lessons. Filter by lesson, coach and place, and book online." });

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const [site, sp] = await Promise.all([getSite(), searchParams]);
  if (!site || !hasTimes(site)) notFound();
  const lessons = site.programmes.filter((p) => bookable(site, p));
  const lesson = lessons.find((p) => p.slug === one(sp, "lesson")) ?? mainProgramme(site) ?? lessons[0]!;
  const place = site.locations.find((l) => l.slug === one(sp, "location"));
  const coach = site.coaches.find((c) => c.slug === one(sp, "coach"));

  const today = todayYmd();
  const last = addDays(today, site.settings.advanceDays);
  const asked = one(sp, "date");
  const wanted = isYmd(asked) && asked >= today && asked <= last ? asked : null;
  // Weeks count from today, so "today" is always the first day of the first one.
  const gap = wanted ? Math.round((Date.parse(wanted) - Date.parse(today)) / 86_400_000) : 0;
  const from = addDays(today, gap - (gap % 7));
  const end = addDays(from, 6);
  const to = end < last ? end : last;
  const times = await freeTimes(site, { programmeId: lesson.id, from, to, coachId: coach?.id, locationId: place?.id });
  const slots = groupTimes(site, times ?? []);
  const week = Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter((d) => d <= to);
  const free = new Set(slots.map((s) => s.ymd));
  const day = wanted && (free.has(wanted) || free.size === 0) ? wanted : (week.find((d) => free.has(d)) ?? week[0]!);
  const ofDay = slots.filter((s) => s.ymd === day);
  const coaches = [...new Map(ofDay.map((s) => [s.coach.id, s.coach])).values()];

  const link = (date: string) => {
    const q = new URLSearchParams({ lesson: lesson.slug, ...(place ? { location: place.slug } : {}), ...(coach ? { coach: coach.slug } : {}), date });
    return `/times?${q}`;
  };
  const nav = buttonClass("secondary", "sm");
  const priceFor = (c: SiteCoach) => (lesson.max === 1 ? c.prices[lesson.id] : undefined) ?? lesson.normalPrice;

  return (
    <>
      <PageTitle title="Free lesson times" intro={`Choose a time, then sign in or create an account to book it. You can book from ${hoursText(site.settings.leadHours)} to ${site.settings.advanceDays} days ahead.`} />
      <div className={`${WRAP} max-w-[60rem] py-6 sm:py-10`}>
        <AutoForm action="/times" className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Filter label="Lesson" name="lesson" value={lesson.slug} options={lessons.map((p) => [p.slug, p.name])} className="col-span-2 md:col-span-1" />
          <Filter label="Place" name="location" value={place?.slug ?? ""} options={[["", "Any place"], ...site.locations.filter((l) => l.hours.length > 0).map((l): [string, string] => [l.slug, l.name])]} />
          <Filter label="Coach" name="coach" value={coach?.slug ?? ""} options={[["", "Any coach"], ...site.coaches.map((c): [string, string] => [c.slug, c.name])]} />
          <input type="hidden" name="date" value={day} />
          <noscript><button className={buttonClass("primary", "md")}>Show times</button></noscript>
        </AutoForm>

        <nav aria-label="Days" className="mt-6 overflow-hidden rounded-2xl border border-silver-light bg-white">
          <ul className="grid grid-cols-7">
            {week.map((d) => (
              <li key={d}>
                <Link
                  href={link(d)}
                  scroll={false}
                  prefetch={false}
                  aria-current={d === day ? "date" : undefined}
                  aria-label={`${longDay(d)}${free.has(d) ? "" : ", nothing free"}`}
                  className={cn("flex flex-col items-center py-3 leading-tight", d === day ? "bg-turf text-white" : free.has(d) ? "hover:bg-paper" : "text-slate hover:bg-paper")}
                >
                  <span className="text-xs">{dayLabel(d, { day: undefined, month: undefined })}</span>
                  <span className={cn("mt-0.5 text-lg tabular-nums", free.has(d) && "font-semibold")}>{Number(d.slice(8))}</span>
                  <span className={cn("mt-1 h-1.5 w-1.5 rounded-full", free.has(d) ? (d === day ? "bg-white" : "bg-turf") : "bg-transparent")} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{longDay(day)}</h2>
          <div className="flex gap-2">
            {from > today && <Link href={link(addDays(from, -7))} className={nav}>Earlier week</Link>}
            {to < last && <Link href={link(addDays(from, 7))} className={nav}>Later week</Link>}
          </div>
          <p className="w-full text-slate">{lesson.name}, {lengthText(lesson)}{!isBundle(lesson) && `, ${groupSize(lesson).toLowerCase()}`}</p>
        </div>

        {coaches.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-silver-light bg-white px-6 py-8">
            <p className="text-lg font-medium">{times === null ? "Free times can't be shown right now." : "No free times in these seven days."}</p>
            <p className="mt-1 text-slate">
              {times === null ? "Please try again in a minute." : place || coach ? "Try any place or any coach, or look at a later week." : "Look at a later week, or try another lesson."}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 empty:hidden">
              {times !== null && (place || coach) && <Link href={`/times?lesson=${lesson.slug}&date=${from}`} className={textLink}>Any place and any coach</Link>}
              <AskButton site={site} about={`a time for ${lesson.name}`} />
            </div>
          </div>
        ) : (
          <div className="mt-2">
            {coaches.map((c) => {
              const price = priceFor(c);
              return (
                <section key={c.id} className="border-b border-silver-light py-6 last:border-0">
                  <div className="flex items-baseline justify-between gap-4">
                    <h3 className="text-lg font-semibold"><Link href={`/coaches/${c.slug}`} className={textLink}>{c.name}</Link></h3>
                    {price !== null && <p className="text-lg font-semibold tabular-nums">{rm(price)}{lesson.max > 1 && <span className="font-normal text-slate"> each</span>}</p>}
                  </div>
                  <Chips slots={ofDay.filter((s) => s.coach.id === c.id)} programmeId={lesson.id} />
                </section>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

/** One coach's times that day: by place (or places) where they can be taken, then by part of the day. */
function Chips({ slots, programmeId }: { slots: ReturnType<typeof groupTimes>; programmeId: string }) {
  const groups = Map.groupBy(slots, (s) => s.places.map((p) => p.name).join(" or "));
  return (
    <div className="mt-1 space-y-6">
      {[...groups].map(([where, list]) => (
        <div key={where}>
          <p className="text-slate">{where}{!list[0]!.instant && ". The coach confirms each booking."}</p>
          <div className="mt-3 space-y-4">
            {[...Map.groupBy(list, (s) => s.part)].map(([part, some]) => (
              <div key={part} className="grid gap-x-6 gap-y-2 md:grid-cols-[6rem_1fr]">
                <h4 className="text-sm font-medium md:pt-3">{part}</h4>
                <ul className={cn("grid gap-2", some.some((s) => s.left !== null) ? "grid-cols-[repeat(auto-fill,minmax(8.6rem,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(5.2rem,1fr))]")}>
                  {some.map((s) => (
                    <li key={s.at}>
                      <Link
                        href={bookHref({ programme: programmeId, coach: s.coach.id, location: s.places.length === 1 ? s.places[0]!.id : undefined, at: s.at })}
                        prefetch={false}
                        className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-silver-light bg-white px-1.5 text-[0.95rem] font-semibold tabular-nums hover:border-ink"
                      >
                        {s.time}
                        {s.left !== null && <span className="text-sm font-normal text-slate">{s.left} left</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Filter({ label, name, value, options, className }: { label: string; name: string; value: string; options: [string, string][]; className?: string }) {
  return (
    <label className={cn("block text-sm font-medium", className)}>
      {label}
      <Select key={value} name={name} defaultValue={value} className="mt-1">
        {options.map(([v, t]) => (
          <option key={v} value={v}>{t}</option>
        ))}
      </Select>
    </label>
  );
}
