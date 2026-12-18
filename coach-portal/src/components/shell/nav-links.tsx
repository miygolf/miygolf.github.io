"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, CalendarDays, ClipboardList, Dumbbell, LayoutDashboard, type LucideIcon, Package, Receipt, Settings, User, Users, Video, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import type { IconName, NavItem } from "@/lib/nav";

const ICONS: Record<IconName, LucideIcon> = {
  dashboard: LayoutDashboard, calendar: CalendarDays, bookings: ClipboardList, clients: Users, lessons: Video, drills: Dumbbell,
  packages: Package, payments: Wallet, notifications: Bell, settings: Settings, "new-booking": ClipboardList, profile: User, receipt: Receipt,
};

export function useIsActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || pathname.startsWith(href + "/");
}

/** Vertical list used by the coach sidebar and its mobile drawer. */
export function SideNav({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const isActive = useIsActive();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {items.map(({ href, label, icon }) => {
        const Icon = ICONS[icon];
        return (
        <Link
          key={href}
          href={href}
          onClick={onNavigate}
          aria-current={isActive(href) ? "page" : undefined}
          className={cn(
            "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white",
            isActive(href) && "bg-white/12 text-white",
          )}
        >
          <Icon className="size-[18px]" aria-hidden />
          {label}
        </Link>
        );
      })}
    </nav>
  );
}

/** Mobile bottom navigation for clients. */
export function BottomNav({ items }: { items: NavItem[] }) {
  const isActive = useIsActive();
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur md:hidden">
      <ul className="mx-auto flex max-w-lg justify-around">
        {items.map(({ href, label, icon }) => {
          const Icon = ICONS[icon];
          return (
          <li key={href} className="flex-1">
            <Link
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground", isActive(href) && "text-primary")}
            >
              <Icon className="size-5" aria-hidden />
              {label}
            </Link>
          </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Horizontal links in the client header on larger screens. */
export function TopNav({ items }: { items: NavItem[] }) {
  const isActive = useIsActive();
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {items.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(href) ? "page" : undefined}
          className={cn("rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted", isActive(href) && "bg-secondary text-primary")}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
