import { BrandLockup } from "@/components/brand-logo";
import { InstallPrompt } from "@/components/pwa/pwa";
import { BottomNav, TopNav } from "@/components/shell/nav-links";
import { SignOutButton } from "@/components/shell/sign-out-button";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { NavItem } from "@/lib/nav";

/** Header with top links on larger screens, bottom navigation on phones. */
export function ClientShell({ items, name, avatarUrl, badges, children }: { items: NavItem[]; name: string; avatarUrl?: string | null; badges?: Record<string, number>; children: React.ReactNode }) {
  const showNav = items.length > 1;
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <BrandLockup className="[&_svg]:size-8" />
          {showNav && <TopNav items={items} badges={badges} />}
          <div className="flex items-center gap-2">
            <UserAvatar name={name} url={avatarUrl} className="size-9 text-xs" />
            <SignOutButton className="hidden sm:inline-flex" />
          </div>
        </div>
      </header>
      <main className={`mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8 ${showNav ? "pb-24 md:pb-8" : ""}`}><InstallPrompt />{children}</main>
      {showNav && <BottomNav items={items} badges={badges} />}
    </div>
  );
}
