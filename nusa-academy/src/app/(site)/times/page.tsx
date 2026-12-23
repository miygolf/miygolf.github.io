import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { buttonClass } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { addDays, dayLabel, isYmd, todayYmd } from "@/features/booking/time";
import { minutesLabel } from "@/features/programmes/constants";
import { freeTimes, getSite, mainProgramme } from "@/features/site/data";
import { groupSize, hoursText } from "@/features/site/format";
import { siteMetadata } from "@/features/site/metadata";
import { PageTitle, WRAP, textLink } from "@/features/site/parts";
import { bookHref, groupTimes, longDay } from "@/features/site/times";
import { cn } from "@/lib/utils";

export const generateMetadata = () => siteMetadata({ path: "/times", title: "Free lesson times", description: "Live free times for golf lessons. Filter by lesson, coach and place, and book online." });

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const [site, sp] = await Promise.all([getSite(), searchParams]);
  if (!site || site.coaches.length === 0) notFound();
  const lesson = site.programmes.find((p) => p.slug === one(sp, "lesson")) ?? mainProgramme(site);
  if (!lesson) redirect("/lessons");
  const lessons = site.programmes.filter((p) => p.locationIds.length > 0);
  const place = site.locations.find((l) => l.slug === one(sp, "location"));
  const coach = site.coaches.find((c) => c.slug === one(sp, "coach"));

  const today = todayYmd();
  const last = addDays(today, site.settings.advanceDays);
  const asked = one(sp, "date");
  const from = isYmd(asked) && asked >= today && asked <= last ? asked : today;
  const end = addDays(from, 6);
  const to = end < last ? end : last;
  const times = await freeTimes(site, { programmeId: lesson.id, from, to, coachId: coach?.id, locationId: place?.id });
  const slots = groupTimes(site, times ?? []);
  const days = [...new Set(slots.map((s) => s.ymd))].sort();

  const link = (date: string) => {
    const q = new URLSearchParams({ lesson: lesson.slug, ...(place ? { location: place.slug } : {}), ...(coach ? { coach: coach.slug } : {}), date });
    return `/times?${q}`;
  };
  const back = addDays(from, -7) < today ? today : addDays(from, -7);
  const nav = buttonClass("secondary", "md");

  return (
    <>
      <PageTitle title="Free lesson times" intro={`Choose a time, then sign in or create an account to book it. Lessons open ${hoursText(site.settings.leadHours)} to ${site.settings.advanceDays} days ahead.`} />
      <div className={`${WRAP} py-8 sm:py-12`}>
        <form action="/times" className="grid items-end gap-4 rounded-2xl border border-silver-light bg-white p-5 sm:grid-cols-3 lg:grid-cols-[1.2fr_1.2fr_1fr_auto]">
          <Filter label="Lesson" name="lesson" value={lesson.slug} options={lessons.map((p) => [p.slug, p.name])} />
          <Filter label="Place" name="location" value={place?.slug ?? ""} options={[["", "Any place"], ...site.locations.map((l): [string, string] => [l.slug, l.name])]} />
          <Filter label="Coach" name="coach" value={coach?.slug ?? ""} options={[["", "Any coach"], ...site.coaches.map((c): [string, string] => [c.slug, c.name])]} />
          <input type="hidden" name="date" value={from} />
          <button className={buttonClass("primary", "md", "sm:col-span-3 lg:col-span-1")}>Show times</button>
        </form>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">{dayLabel(from)} to {dayLabel(to)}</h2>
            <p className="mt-0.5 text-slate">{lesson.name}, {minutesLabel(lesson.minutes)}, {groupSize(lesson).toLowerCase()}</p>
          </div>
          <nav aria-label="Weeks" className="flex gap-2">
            {from > today && <Link href={link(back)} className={nav}>Earlier</Link>}
            {to < last && <Link href={link(addDays(from, 7))} className={nav}>Later</Link>}
          </nav>
        </div>

        {days.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-silver-light bg-white px-6 py-10">
            <p className="text-lg font-medium">{times === null ? "Free times can't be shown right now." : "Nothing free in these days."}</p>
            <p className="mt-1 text-slate">
              {times === null ? "Please try again in a minute." : place || coach ? "Try any place or any coach, or look at a later week." : "Look at a later week, or try another lesson."}
            </p>
            {times !== null && (place || coach) && <Link href={`/times?lesson=${lesson.slug}&date=${from}`} className={`${textLink} mt-4 inline-block`}>Any place and any coach</Link>}
          </div>
        ) : (
          <div className="mt-4">
            {days.map((d) => {
              const daySlots = slots.filter((s) => s.ymd === d);
              const coaches = [...new Map(daySlots.map((s) => [s.coach.id, s.coach])).values()];
              return (
                <section key={d} className="border-t border-silver-light py-7">
                  <h3 className="text-lg font-semibold tracking-tight">{longDay(d)}</h3>
                  <div className="mt-4 space-y-6">
                    {coaches.map((c) => (
                      <div key={c.id} className="grid gap-x-8 gap-y-2.5 md:grid-cols-[13rem_1fr]">
                        <p className="font-medium md:pt-2"><Link href={`/coaches/${c.slug}`} className={textLink}>{c.name}</Link></p>
                        <Chips slots={daySlots.filter((s) => s.coach.id === c.id)} programmeId={lesson.id} />
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

/** One coach's times that day, under the place (or places) where they can be taken. */
function Chips({ slots, programmeId }: { slots: ReturnType<typeof groupTimes>; programmeId: string }) {
  const groups = Map.groupBy(slots, (s) => s.places.map((p) => p.name).join(" or "));
  return (
    <div className="space-y-4">
      {[...groups].map(([where, list]) => (
        <div key={where}>
          <p className="mb-2 text-[0.95rem] text-slate md:pt-2">{where}{!list[0]!.instant && ". The coach confirms each booking."}</p>
          <ul className={cn("grid gap-2 sm:flex sm:flex-wrap", list.some((s) => s.left !== null) ? "grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(4.4rem,1fr))]")}>
            {list.map((s) => (
              <li key={s.at}>
                <Link
                  href={bookHref({ programme: programmeId, coach: s.coach.id, location: s.places.length === 1 ? s.places[0]!.id : undefined, at: s.at })}
                  prefetch={false}
                  className={"flex min-h-11 items-center justify-center gap-2 rounded-xl border border-silver-light bg-white px-2 font-semibold tabular-nums hover:border-ink sm:px-3.5"}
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
  );
}

function Filter({ label, name, value, options }: { label: string; name: string; value: string; options: [string, string][] }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <Select key={value} name={name} defaultValue={value} className="mt-1.5">
        {options.map(([v, t]) => (
          <option key={v} value={v}>{t}</option>
        ))}
      </Select>
    </label>
  );
}
