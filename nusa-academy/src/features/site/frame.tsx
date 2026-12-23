import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";
import { academyName } from "@/lib/academy";
import { getAccess } from "@/lib/auth/access";
import type { Site } from "./data";
import { hasPrices, hasTimes, listText, waLink } from "./format";
import { WRAP } from "./parts";
import { DesktopNav, PhoneMenu, type NavLink } from "./site-nav";

/** Pages with nothing to show yet stay out of the menu (and out of the sitemap). */
export function siteLinks(site: Site): NavLink[] {
  return [
    site.programmes.length > 0 && { href: "/lessons", label: hasPrices(site) ? "Lessons & prices" : "Lessons" },
    site.coaches.length > 0 && { href: "/coaches", label: "Coaches" },
    site.locations.length > 0 && { href: "/locations", label: "Locations" },
    hasTimes(site) && { href: "/times", label: "Free times" },
  ].filter((x): x is NavLink => Boolean(x));
}

/** Header and footer of every public page. */
export async function SiteFrame({ site, children }: { site: Site; children: ReactNode }) {
  const [name, access] = await Promise.all([academyName(), getAccess()]);
  const links = siteLinks(site);
  const account = access ? { href: "/", label: "My account" } : { href: "/login", label: "Sign in" };
  const { whatsapp, email, social } = site.settings;
  const footLink = "text-silver hover:text-white";
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-paper site">
      <a href="#content" className="sr-only z-30 rounded-lg bg-white px-4 py-2 font-medium focus:not-sr-only focus:absolute focus:left-3 focus:top-3">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 bg-ink text-white">
        <div className={`${WRAP} flex h-16 items-center lg:h-20 justify-between gap-3 sm:gap-6`}>
          <Link href={access ? "/lessons" : "/"}>
            <Logo onDark />
            <span className="sr-only"> home</span>
          </Link>
          <DesktopNav links={links} />
          <div className="flex items-center gap-2.5 sm:gap-5">
            <Link href={account.href} className="hidden text-[0.95rem] text-silver hover:text-white lg:block">
              {account.label}
            </Link>
            <ButtonLink href="/book" variant="silver" >
              <span>Book<span className="max-[389px]:sr-only"> a lesson</span></span>
            </ButtonLink>
            <PhoneMenu links={[...links, account]} whatsapp={whatsapp ? waLink(whatsapp, "Hi, I have a question about golf lessons.") : null} />
          </div>
        </div>
      </header>
      <main id="content" className="flex-1">
        {children}
      </main>
      <footer className="bg-ink pb-10 pt-14 text-white">
        <div className={`${WRAP} grid gap-10 sm:grid-cols-[1.5fr_1fr_1fr]`}>
          <div>
            <Logo onDark />
            {site.locations.length > 0 && <p className="mt-5 max-w-xs text-[0.95rem] text-silver">Golf coaching in {placeNames(site)}.</p>}
          </div>
          <nav aria-label="Footer">
            <ul className="space-y-2.5 text-[0.95rem]">
              {links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className={footLink}>{l.label}</Link>
                </li>
              ))}
              <li><Link href={account.href} className={footLink}>{account.label}</Link></li>
            </ul>
          </nav>
          <ul className="space-y-2.5 text-[0.95rem]">
            {whatsapp && <li><a href={waLink(whatsapp)} className={footLink}>WhatsApp us</a></li>}
            {email && <li><a href={`mailto:${email}`} className={`${footLink} break-all`}>{email}</a></li>}
            {social.map((s) => (
              <li key={s.label}><a href={s.url} rel="noopener" className={footLink}>{s.label}</a></li>
            ))}
            <li><Link href="/privacy" className={footLink}>Privacy notice</Link></li>
          </ul>
        </div>
        <p className={`${WRAP} mt-12 text-sm text-silver/70`}>© {new Date().getFullYear()} {name}</p>
      </footer>
    </div>
  );
}

/** "Shah Alam, Kuala Lumpur and Putrajaya" */
export function placeNames(site: Site, max = 99): string {
  const cities = [...new Set(site.locations.map((l) => l.city))];
  return cities.length > max ? `${cities.slice(0, max - 1).join(", ")} and more` : listText(cities);
}
