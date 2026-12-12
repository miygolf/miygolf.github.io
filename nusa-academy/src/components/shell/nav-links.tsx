"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/lib/auth/portals";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./nav-icons";

function isActive(pathname: string, href: string, isRoot: boolean) {
  return isRoot ? pathname === href : pathname === href || pathname.startsWith(href + "/");
}

export function SidebarLinks({ items, rootHref }: { items: NavItem[]; rootHref: string }) {
  const pathname = usePathname();
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const Icon = NAV_ICONS[item.icon];
        const active = isActive(pathname, item.href, item.href === rootHref);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition",
                active ? "bg-white text-ink shadow-sm" : "text-silver hover:bg-steel hover:text-white",
              )}
            >
              <Icon className={cn("h-4 w-4", active ? "text-ink" : "text-silver/80 group-hover:text-white")} aria-hidden="true" />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function BottomNav({ items, rootHref }: { items: NavItem[]; rootHref: string }) {
  const pathname = usePathname();
  const shown = items.filter((i) => i.mobile).slice(0, 4);
  const all = [...shown, { href: "/account", label: "Account", icon: "account" as const }];
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-steel bg-ink/95 backdrop-blur lg:hidden">
      <ul className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))` }}>
        {all.map((item) => {
          const Icon = NAV_ICONS[item.icon];
          const active = isActive(pathname, item.href, item.href === rootHref);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn("flex flex-col items-center gap-1 py-2.5 text-[0.68rem] font-medium", active ? "text-white" : "text-silver/70")}
              >
                <span className={cn("grid h-7 w-12 place-items-center rounded-full transition", active && "bg-white/12")}>
                  <Icon className="h-[1.15rem] w-[1.15rem]" aria-hidden="true" />
                </span>
                <span className="max-w-full truncate px-1">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
