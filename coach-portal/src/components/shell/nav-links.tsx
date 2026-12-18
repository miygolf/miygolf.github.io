"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { Bell, CalendarDays, ClipboardList, Dumbbell, LayoutDashboard, type LucideIcon, MoreHorizontal, Package, Receipt, Settings, User, Users, Video, Wallet } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { IconName, NavItem } from "@/lib/nav";

const ICONS: Record<IconName, LucideIcon> = {
  dashboard: LayoutDashboard, calendar: CalendarDays, bookings: ClipboardList, clients: Users, lessons: Video, drills: Dumbbell,
  packages: Package, payments: Wallet, notifications: Bell, settings: Settings, "new-booking": ClipboardList, profile: User, receipt: Receipt,
};

/** Unread count shown next to a nav item. Always readable by screen readers, hidden when zero. */
function CountBadge({ n, className }: { n?: number; className?: string }) {
  if (!n) return null;
  return <span className={cn("inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-bold leading-5 text-accent-foreground", className)}><span aria-hidden>{n > 99 ? "99+" : n}</span><span className="sr-only">{n} unread</span></span>;
}

export function useIsActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || pathname.startsWith(href + "/");
}

/** Vertical list used by the coach sidebar and its mobile drawer. */
export function SideNav({ items, onNavigate, badges }: { items: NavItem[]; onNavigate?: () => void; badges?: Record<string, number> }) {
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
          <span className="flex-1">{label}</span>
          <CountBadge n={badges?.[href]} />
        </Link>
        );
      })}
    </nav>
  );
}

/** Mobile bottom navigation for clients. Items marked `more` live behind a "More" button. */
export function BottomNav({ items, badges }: { items: NavItem[]; badges?: Record<string, number> }) {
  const isActive = useIsActive();
  const [open, setOpen] = React.useState(false);
  const main = items.filter((i) => !i.more);
  const extra = items.filter((i) => i.more);
  const moreActive = extra.some((i) => isActive(i.href));
  const cell = "flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground";
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur md:hidden">
      <ul className="mx-auto flex max-w-lg justify-around">
        {main.map(({ href, label, icon }) => {
          const Icon = ICONS[icon];
          return (
            <li key={href} className="flex-1">
              <Link href={href} aria-current={isActive(href) ? "page" : undefined} className={cn(cell, isActive(href) && "text-primary")}>
                <span className="relative"><Icon className="size-5" aria-hidden /><CountBadge n={badges?.[href]} className="absolute -right-3 -top-2 min-w-4 px-1 text-[10px] leading-4" /></span>
                {label}
              </Link>
            </li>
          );
        })}
        {extra.length > 0 && (
          <li className="flex-1">
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <button type="button" className={cn(cell, moreActive && "text-primary")}><MoreHorizontal className="size-5" aria-hidden />More</button>
              </DialogTrigger>
              <DialogContent>
                <DialogTitle>More</DialogTitle>
                <DialogDescription className="sr-only">Other pages</DialogDescription>
                <ul className="mt-3 space-y-1">
                  {extra.map(({ href, label, icon }) => {
                    const Icon = ICONS[icon];
                    return (
                      <li key={href}>
                        <Link href={href} onClick={() => setOpen(false)} aria-current={isActive(href) ? "page" : undefined}
                          className={cn("flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm font-medium hover:bg-muted", isActive(href) && "bg-secondary text-primary")}>
                          <Icon className="size-5" aria-hidden />{label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </DialogContent>
            </Dialog>
          </li>
        )}
      </ul>
    </nav>
  );
}

/** Horizontal links in the client header on larger screens. */
export function TopNav({ items, badges }: { items: NavItem[]; badges?: Record<string, number> }) {
  const isActive = useIsActive();
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {items.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(href) ? "page" : undefined}
          className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted", isActive(href) && "bg-secondary text-primary")}
        >
          {label}
          <CountBadge n={badges?.[href]} />
        </Link>
      ))}
    </nav>
  );
}
