import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { ymdOf } from "@/features/booking/time";
import { freeTimes, getSite } from "@/features/site/data";
import { hasTimes, listText, rm } from "@/features/site/format";
import { AskButton, PageTitle, WRAP, textLink } from "@/features/site/parts";
import { bookHref, clockRange, groupTimes, longDay } from "@/features/site/times";
import { getAccess } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Book a lesson", description: "Choose a golf lesson and a time, then create a free account to book it.", robots: { index: false, follow: false } };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);

/**
 * From the website into the booking pages. Signed in: straight to the right
 * step of the student's or parent's booking. Signed out: what was chosen, and
 * the two ways in. Nothing is held here; the booking itself checks the time again.
 */
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const [site, sp, access] = await Promise.all([getSite(), searchParams, getAccess()]);
  if (!site) notFound();
  const buying = one(sp, "package") === "1";
  const programme = site.programmes.find((p) => p.id === one(sp, "programme"));
  const coach = site.coaches.find((c) => c.id === one(sp, "coach"));
  let place = site.locations.find((l) => l.id === one(sp, "location"));
  const atRaw = Date.parse(one(sp, "at") ?? "");
  const at = programme && coach && atRaw > Date.now() ? new Date(atRaw).toISOString() : undefined;

  // The coach is free at more than one place at this time: choose one first.
  if (at && !place) {
    const day = ymdOf(at);
    const slot = groupTimes(site, (await freeTimes(site, { programmeId: programme!.id, from: day, to: day, coachId: coach!.id })) ?? []).find((s) => s.at === at);
    if (!slot) redirect(`/times?lesson=${programme!.slug}&coach=${coach!.slug}&date=${day}`);
    if (slot.places.length > 1) {
      return (
        <>
          <PageTitle title="Which place suits you?" intro={`${coach!.name} can teach at more than one place on ${longDay(day)} at ${slot.time}.`} />
          <ul className={`${WRAP} max-w-2xl py-8`}>
            {slot.places.map((l) => (
              <li key={l.id} className="border-b border-silver-light">
                <Link href={bookHref({ programme: programme!.id, coach: coach!.id, location: l.id, at })} className="block py-5">
                  <span className={`${textLink} text-xl`}>{l.name}</span>
                  <span className="mt-1 block text-slate">{l.address.join(", ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      );
    }
    place = slot.places[0];
  }

  const query = new URLSearchParams();
  if (place) query.set("location", place.id);
  if (programme) query.set("programme", programme.id);
  if (coach) query.set("coach", coach.id);
  if (at) query.set("at", at);
  const q = query.toString();

  if (access) {
    const portals = (["student", "parent"] as const).filter((r) => access.roles.includes(r));
    const to = (portal: string) => (buying ? `/${portal}/packages/buy` : `/${portal}/book${q ? `?${q}` : ""}`);
    if (portals.length === 0) redirect("/");
    if (portals.length === 1) redirect(to(portals[0]!));
    return (
      <>
        <PageTitle title="Who is it for?" />
        <div className={`${WRAP} flex flex-wrap gap-3 py-10`}>
          <ButtonLink href={to("student")} size="lg">For me</ButtonLink>
          <ButtonLink href={to("parent")} size="lg" variant="secondary">For my child</ButtonLink>
        </div>
      </>
    );
  }

  // Nothing chosen yet: choosing comes first, the account after.
  if (!q && !buying && hasTimes(site)) redirect("/times");
  if (!q && !buying && site.programmes.length > 0) redirect("/lessons");

  const next = encodeURIComponent(buying ? "/book?package=1" : `/book${q ? `?${q}` : ""}`);
  const end = at && programme ? new Date(Date.parse(at) + programme.minutes * 60000).toISOString() : undefined;
  const price = programme ? ((programme.max === 1 && coach ? coach.prices[programme.id] : undefined) ?? programme.normalPrice) : null;
  const rows: [string, string][] = [
    ...(at && end ? [["When", `${longDay(ymdOf(at, place?.timezone))}, ${clockRange(at, end, place?.timezone)}`] as [string, string]] : []),
    ...(programme ? [["Lesson", programme.name] as [string, string]] : []),
    ...(coach ? [["Coach", coach.name] as [string, string]] : []),
    ...(place ? [["Where", place.name] as [string, string]] : []),
    ...(price !== null && place && programme && programme.price?.from === programme.price?.to ? [["Price", rm(price)] as [string, string]] : []),
  ];
  return (
    <>
      <PageTitle title={buying ? "Sign in to buy a package" : at ? "Nearly there" : "Book a lesson"} intro={q ? "Create a free account or sign in, and you carry on from here." : "Create a free account or sign in to carry on."} />
      <div className={`${WRAP} py-10 sm:py-14`}>
        <div className="max-w-xl">
          {rows.length > 0 && (
            <dl className="mb-8 grid grid-cols-[5.5rem_1fr] gap-y-2.5 rounded-2xl border border-silver-light bg-white p-6 text-[1.05rem]">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-slate">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="flex flex-wrap gap-3">
            <ButtonLink href={`/signup?next=${next}`} size="lg">Create an account</ButtonLink>
            <ButtonLink href={`/login?next=${next}`} size="lg" variant="secondary">Sign in</ButtonLink>
          </div>
          {!buying && !at && <p className="mt-6 text-slate">Next you choose {listText([!place && "a place", !programme && "a lesson", "a coach", "a free time"].filter((x) => typeof x === "string"))}. You see the price before you confirm.</p>}
          {!at && <AskButton site={site} about={programme?.name ?? (place ? `lessons at ${place.name}` : undefined)} label="Not ready? Ask on WhatsApp" className="mt-6" />}
          {at && (
            <p className="mt-6 text-slate">
              The time is not held yet, so someone else can still take it.{" "}
              <Link href={`/times?lesson=${programme!.slug}&coach=${coach!.slug}&date=${ymdOf(at, place?.timezone)}`} className={`${textLink} text-ink`}>Choose another time</Link>
            </p>
          )}
        </div>
      </div>
    </>
  );
}
