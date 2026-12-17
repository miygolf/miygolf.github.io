import { SignOutButton } from "@/components/pwa/sign-out-button";
import Link from "next/link";
import { LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/avatar";
import { GuidedTour } from "@/features/tour/guided-tour";
import { TourHelpButton } from "@/features/tour/help-button";
import { isTourKey } from "@/features/tour/steps";
import { manualLinks } from "@/features/tour/manual";
import { academyName } from "@/lib/academy";
import { PORTALS, portalLabel, portalsForRoles, type PortalKey } from "@/lib/auth/portals";
import type { Access } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { videoAppNavItem } from "@/lib/video-app";
import { BottomNav, SidebarLinks } from "./nav-links";
import { NetworkStatus } from "./network-status";
import { NotificationBell } from "./notification-bell";

export async function AppShell({ access, portal, children }: { access: Access; portal: PortalKey; children: ReactNode }) {
  const current = PORTALS[portal];
  // Guided tour of the portal's home page: shown until they finish or skip it.
  const tour = isTourKey(portal) ? portal : null;
  const nav = current.nav.filter((i) => !i.permission || access.permissions.includes(i.permission));
  // Coaches, students and parents also get the outside video app: their coach's own
  // profile link, or the academy's, when one is set. Read at the same time as the tour.
  const [tourSeen, videoApp] = await Promise.all([
    (async () => {
      if (!tour) return true;
      const supabase = await createClient();
      const { data, error } = await supabase.from("guided_tours_seen").select("tour").eq("tour", tour).maybeSingle();
      return Boolean(data) || Boolean(error);
    })(),
    portal === "coach" || portal === "student" || portal === "parent" ? videoAppNavItem(access, portal) : null,
  ]);
  if (videoApp) nav.push(videoApp);
  // The pages under "More" on a phone (as BottomNav splits them), named in the staff tours.
  const inBar = nav.filter((i) => i.mobile).slice(0, 4);
  const morePages = nav.filter((i) => !inBar.includes(i)).map((i) => i.label);
  const others = portalsForRoles(access.roles).filter((p) => p.key !== portal);
  const roleLabel = portalLabel(current, access.roles);

  return (
    <div className="min-h-dvh lg:pl-72">
      <NetworkStatus />

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col bg-ink px-4 py-5 lg:flex">
        <div className="flex items-center justify-between gap-2 px-2">
          <Link href={current.basePath}>
            <Logo onDark />
          </Link>
          <div className="flex items-center gap-1">
            {tour && <TourHelpButton />}
            <span data-tour="bell">
              <NotificationBell userId={access.user_id} />
            </span>
          </div>
        </div>
        <div className="mt-6 rounded-xl border border-steel bg-graphite px-3 py-2.5">
          <p className="text-[0.65rem] font-medium uppercase tracking-[0.22em] text-silver/70">Portal</p>
          <p className="silver-text text-sm font-semibold">{roleLabel}</p>
        </div>
        <nav aria-label="Main" className="mt-5 flex-1 overflow-y-auto">
          <SidebarLinks items={nav} rootHref={current.basePath} />
          {others.length > 0 && (
            <div className="mt-8">
              <p className="px-3 pb-2 text-[0.65rem] font-medium uppercase tracking-[0.22em] text-silver/60">Switch portal</p>
              <ul className="space-y-0.5">
                {others.map((p) => (
                  <li key={p.key}>
                    <Link href={p.basePath} className="block rounded-xl px-3 py-2 text-sm text-silver hover:bg-steel hover:text-white">
                      {portalLabel(p, access.roles)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </nav>
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-steel bg-graphite p-3">
          <Avatar name={access.full_name} />
          <Link href="/account" className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{access.full_name || "My account"}</p>
            <p className="truncate text-xs text-silver/70">{access.email}</p>
          </Link>
          <SignOutButton className="grid h-8 w-8 place-items-center rounded-lg text-silver hover:bg-steel hover:text-white">
            <LogOut className="h-4 w-4" />
          </SignOutButton>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between bg-ink px-4 py-3 lg:hidden">
        <Link href={current.basePath}>
          <Logo onDark />
        </Link>
        <div className="flex items-center gap-2">
          {tour && <TourHelpButton />}
          <span data-tour="bell">
            <NotificationBell userId={access.user_id} />
          </span>
          {others.length > 0 && (
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-lg border border-steel px-2.5 py-1.5 text-xs text-silver">{roleLabel} ▾</summary>
              <div className="absolute right-0 z-40 mt-2 w-48 rounded-xl border border-steel bg-graphite p-1 shadow-[var(--shadow-pop)]">
                {others.map((p) => (
                  <Link key={p.key} href={p.basePath} className="block rounded-lg px-3 py-2 text-sm text-silver hover:bg-steel hover:text-white">
                    {portalLabel(p, access.roles)}
                  </Link>
                ))}
              </div>
            </details>
          )}
          <SignOutButton className="grid h-9 w-9 place-items-center rounded-lg text-silver">
            <LogOut className="h-4 w-4" />
          </SignOutButton>
        </div>
      </header>

      <main className={cn("mx-auto w-full max-w-6xl px-4 pt-6 pb-28 sm:px-6 lg:px-10 lg:pt-10 lg:pb-12")}>{children}</main>

      <BottomNav items={nav} rootHref={current.basePath} />
      {tour && (
        <GuidedTour
          tour={tour}
          home={current.basePath}
          autoStart={!tourSeen}
          academy={await academyName()}
          firstName={access.full_name.split(/\s+/)[0] ?? ""}
          morePages={morePages}
          manuals={manualLinks(tour)}
        />
      )}
    </div>
  );
}
