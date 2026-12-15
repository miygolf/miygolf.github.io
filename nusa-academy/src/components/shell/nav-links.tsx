"use client";
import Link from "next/link";
import { useEffect, useState, type ComponentProps } from "react";
import { ExternalLink, MoreHorizontal } from "lucide-react";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/lib/auth/portals";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./nav-icons";

function isActive(pathname: string, href: string, isRoot: boolean) {
  return isRoot ? pathname === href : pathname === href || pathname.startsWith(href + "/");
}

/** A menu link: an app page, or another site (the academy's video app) in a new tab. */
function NavLink({ item, ...props }: { item: NavItem } & Omit<ComponentProps<"a">, "href">) {
  if (item.external) return <a href={item.href} target="_blank" rel="noopener noreferrer" data-external="true" {...props} />;
  return <Link href={item.href} {...props} />;
}
const OutIcon = () => <ExternalLink className="ml-auto h-3.5 w-3.5 opacity-60" aria-label="(opens in a new tab)" />;

export function SidebarLinks({ items, rootHref }: { items: NavItem[]; rootHref: string }) {
  const pathname = usePathname();
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const Icon = NAV_ICONS[item.icon];
        const active = !item.external && isActive(pathname, item.href, item.href === rootHref);
        return (
          <li key={item.href}>
            <NavLink
              item={item}
              data-tour={item.external ? undefined : `nav:${item.href}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition",
                active ? "bg-white text-ink shadow-sm" : "text-silver hover:bg-steel hover:text-white",
              )}
            >
              <Icon className={cn("h-4 w-4", active ? "text-ink" : "text-silver/80 group-hover:text-white")} aria-hidden="true" />
              {item.label}
              {item.external && <OutIcon />}
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

export function BottomNav({ items, rootHref }: { items: NavItem[]; rootHref: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Close the sheet whenever the page changes.
  useEffect(() => setOpen(false), [pathname]);

  const shown = items.filter((i) => i.mobile).slice(0, 4);
  const rest = items.filter((i) => !shown.includes(i));
  const account: NavItem = { href: "/account", label: "Account", icon: "account" };
  const inMore = [...rest, account];
  const useMore = rest.length > 0;
  const bar = useMore ? shown : [...shown, account];
  const moreActive = inMore.some((i) => !i.external && isActive(pathname, i.href, false));
  const cols = bar.length + (useMore ? 1 : 0);

  const cell = (active: boolean) =>
    cn("flex w-full flex-col items-center gap-1 py-2.5 text-[0.68rem] font-medium", active ? "text-white" : "text-silver/70");
  const pill = (active: boolean) => cn("grid h-7 w-12 place-items-center rounded-full transition", active && "bg-white/12");

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-30 bg-ink/50 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
      )}
      {open && (
        <div
          id="more-menu"
          role="dialog"
          aria-label="More"
          className="safe-bottom fixed inset-x-0 bottom-[4.25rem] z-40 mx-3 rounded-2xl border border-steel bg-graphite p-2 shadow-[var(--shadow-pop)] lg:hidden"
        >
          <ul className="grid grid-cols-2 gap-1">
            {inMore.map((item) => {
              const Icon = NAV_ICONS[item.icon];
              const active = !item.external && isActive(pathname, item.href, false);
              return (
                <li key={item.href}>
                  <NavLink
                    item={item}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-3 text-sm",
                      active ? "bg-white text-ink" : "text-silver hover:bg-steel hover:text-white",
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {item.label}
                    {item.external && <OutIcon />}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-steel bg-ink/95 backdrop-blur lg:hidden">
        <ul className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {bar.map((item) => {
            const Icon = NAV_ICONS[item.icon];
            const active = isActive(pathname, item.href, item.href === rootHref);
            return (
              <li key={item.href}>
                <Link href={item.href} data-tour={`nav:${item.href}`} aria-current={active ? "page" : undefined} className={cell(active)}>
                  <span className={pill(active)}>
                    <Icon className="h-[1.15rem] w-[1.15rem]" aria-hidden="true" />
                  </span>
                  <span className="max-w-full truncate px-1">{item.label}</span>
                </Link>
              </li>
            );
          })}
          {useMore && (
            <li>
              <button
                type="button"
                data-tour="more"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                aria-controls="more-menu"
                className={cell(open || moreActive)}
              >
                <span className={pill(open || moreActive)}>
                  <MoreHorizontal className="h-[1.15rem] w-[1.15rem]" aria-hidden="true" />
                </span>
                <span>More</span>
              </button>
            </li>
          )}
        </ul>
      </nav>
    </>
  );
}
