import Link from "next/link";
import type { ReactNode } from "react";
import { AUDIENCE_LABEL } from "@/features/programmes/constants";
import { cn, initials } from "@/lib/utils";
import type { Site, SiteCoach, SiteLocation, SitePackage, SiteProgramme } from "./data";
import { buttonClass } from "@/components/ui/button";
import { groupSize, isBundle, lengthText, openingHours, priceText, rm, waLink } from "./format";

export const WRAP = "mx-auto w-full max-w-[75rem] px-5 sm:px-8";

export function Section({ id, title, intro, action, children, className }: { id?: string; title: ReactNode; intro?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-20 py-14 sm:py-20", className)}>
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="max-w-2xl">
            <h2 className="text-[1.9rem] font-semibold leading-[1.1] tracking-[-0.025em] text-balance sm:text-4xl">{title}</h2>
            {intro && <p className="mt-3 text-[1.05rem] leading-relaxed text-pretty text-slate">{intro}</p>}
          </div>
          {action}
        </div>
        <div className="mt-8 sm:mt-10">{children}</div>
      </div>
    </section>
  );
}

/** Title block of an inner page, on black under the header. */
export function PageTitle({ title, intro, children }: { title: string; intro?: ReactNode; children?: ReactNode }) {
  return (
    <div className="bg-ink pb-12 pt-10 text-white sm:pb-16 sm:pt-14">
      <div className={WRAP}>
        <h1 className="max-w-3xl text-[2.4rem] font-semibold leading-[1.03] tracking-[-0.03em] text-balance sm:text-6xl">{title}</h1>
        {intro && <p className="mt-4 max-w-2xl text-lg leading-relaxed text-pretty text-silver">{intro}</p>}
        {children}
      </div>
    </div>
  );
}

export const textLink = "font-medium underline decoration-silver decoration-1 underline-offset-4 hover:decoration-ink";

/** Asks a question on WhatsApp, or by email, with the first line already written. Nothing when the academy has given neither. */
export function AskButton({ site, about, label = "Ask us on WhatsApp", variant = "secondary", className }: { site: Site; about?: string; label?: string; variant?: "secondary" | "silver"; className?: string }) {
  const { whatsapp, email } = site.settings;
  if (!whatsapp && !email) return null;
  return (
    <a href={whatsapp ? waLink(whatsapp, `Hi, I have a question about ${about ?? "golf lessons"}.`) : `mailto:${email}`} className={buttonClass(variant, "lg", className)}>
      {whatsapp ? label : "Ask us by email"}
    </a>
  );
}

/** Photo, or quiet initials when the coach has none yet. */
export function CoachPhoto({ coach, className, eager }: { coach: SiteCoach; className?: string; eager?: boolean }) {
  return coach.photo ? (
    // eslint-disable-next-line @next/next/no-img-element -- served and cached by our own route, already resized
    <img src={coach.photo} alt={`Coach ${coach.name}`} width={800} height={1000} loading={eager ? "eager" : "lazy"} className={cn("aspect-[4/5] w-full bg-mist object-cover", className)} />
  ) : (
    <div className={cn("grid aspect-[4/5] w-full place-items-center bg-mist", className)} aria-hidden="true">
      <InitialsBadge name={coach.name} />
    </div>
  );
}

const InitialsBadge = ({ name }: { name: string }) => (
  <span className="grid h-16 w-16 place-items-center rounded-full bg-turf text-xl font-semibold tracking-tight text-white" aria-hidden="true">{initials(name)}</span>
);

export function CoachCard({ coach, site, heading: Heading = "h3", photos }: { coach: SiteCoach; site: Site; heading?: "h2" | "h3"; photos: boolean }) {
  const places = coach.locationIds.map((id) => site.locations.find((l) => l.id === id)?.name).filter(Boolean);
  return (
    <Link href={`/coaches/${coach.slug}`} className="group block">
      {photos ? <CoachPhoto coach={coach} className="rounded-2xl" /> : <InitialsBadge name={coach.name} />}
      <Heading className="mt-3 text-lg font-semibold leading-snug tracking-tight sm:mt-4 sm:text-xl underline decoration-transparent decoration-1 underline-offset-4 group-hover:decoration-silver">{coach.name}</Heading>
      {coach.title && <p className="text-slate">{coach.title}</p>}
      {coach.specialties.length > 0 && <p className="mt-2 text-[0.95rem]">{coach.specialties.slice(0, 4).join(", ")}</p>}
      {places.length > 0 && <p className="mt-1 text-[0.95rem] text-slate">{places.join(" and ")}</p>}
    </Link>
  );
}

/** Coaches side by side: rows of three or four, whichever leaves the fuller last row. */
export function CoachGrid({ site, coaches, heading }: { site: Site; coaches: SiteCoach[]; heading?: "h2" | "h3" }) {
  // Without a single photo there is nothing to line up: initials only, no empty frames.
  const photos = coaches.some((c) => c.photo);
  return (
    <ul className={cn("grid grid-cols-2 gap-x-4 gap-y-9 sm:gap-x-6", coaches.length % 4 === 0 || coaches.length === 7 ? "lg:grid-cols-4" : "sm:grid-cols-3")}>
      {coaches.map((c) => (
        <li key={c.id}>
          <CoachCard coach={c} site={site} heading={heading} photos={photos} />
        </li>
      ))}
    </ul>
  );
}

/** Rate-card line for a lesson. */
export function LessonRow({ p, href, price = priceText(p.price) }: { p: SiteProgramme; href: string; price?: string | null }) {
  return (
    <li className="border-t border-silver-light last:border-b">
      <Link href={href} className="group grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-1 py-5 sm:grid-cols-[1.1fr_1.4fr_auto]">
        <h3 className="text-xl font-semibold tracking-tight underline decoration-transparent decoration-1 underline-offset-4 group-hover:decoration-silver">{p.name}</h3>
        <div className="col-span-2 row-start-2 text-slate sm:col-span-1 sm:row-start-auto">
          {p.description && <p className="text-pretty text-ink/90">{p.description}</p>}
          <p className="text-[0.95rem]">
            {lengthText(p)}{!isBundle(p) && `, ${groupSize(p).toLowerCase()}`}
            {p.audience !== "all" && `, ${AUDIENCE_LABEL[p.audience]?.toLowerCase()}`}
          </p>
        </div>
        {price && <p className="text-right text-xl font-semibold tabular-nums tracking-tight">{price}</p>}
      </Link>
    </li>
  );
}

export function PackageCard({ k }: { k: SitePackage }) {
  const each = k.price && k.credits > 1 ? k.price.from / k.credits : null;
  const limits = [
    k.programmes.length > 0 && `For ${k.programmes.join(", ")}`,
    k.audience !== "all" && `${AUDIENCE_LABEL[k.audience]} only`,
    k.locations.length > 0 && `At ${k.locations.join(", ")}`,
    k.coaches.length > 0 && `With ${k.coaches.join(", ")}`,
  ].filter(Boolean);
  return (
    <li className="flex flex-col rounded-2xl border border-silver-light bg-white p-6">
      <h3 className="text-lg font-semibold tracking-tight">{k.name}</h3>
      {k.price && <p className="mt-3 text-3xl font-semibold tabular-nums tracking-[-0.03em]">{priceText(k.price)}</p>}
      <p className={cn("text-slate", k.price ? "mt-1" : "mt-3")}>
        {k.credits} lesson{k.credits === 1 ? "" : "s"}
        {each !== null && `, ${k.price!.from === k.price!.to ? "" : "from "}${rm(Math.round(each * 100) / 100)} each`}. Use within {k.validityDays} days.
      </p>
      {k.description && <p className="mt-3 text-pretty">{k.description}</p>}
      {limits.length > 0 && <p className="mt-3 text-sm text-slate">{limits.join(". ")}.</p>}
    </li>
  );
}

/** The days and hours with lessons. Days without are left out: the venue itself may well be open. */
export function Hours({ l }: { l: SiteLocation }) {
  const rows = openingHours(l).filter((r) => !r.closed);
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[5.5rem_1fr] gap-y-1 tabular-nums">
      {rows.map((r) => (
        <div key={r.days} className="contents">
          <dt className="text-slate">{r.days}</dt>
          <dd>{r.hours}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Structured data for search engines. "<" is escaped so no text can close the script. */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
