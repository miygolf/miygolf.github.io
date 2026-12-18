"use client";
import * as React from "react";
import { Menu } from "lucide-react";
import { BrandLockup } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { InstallPrompt } from "@/components/pwa/pwa";
import { SideNav } from "@/components/shell/nav-links";
import type { NavItem } from "@/lib/nav";

/** Dark sidebar on desktop; slide-in drawer on phones and tablets. `footer` is the server-rendered user block. */
export function CoachShell({ items, footer, badges, children }: { items: NavItem[]; footer: React.ReactNode; badges?: Record<string, number>; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col justify-between bg-charcoal p-4 lg:flex">
        <div className="space-y-8">
          <div className="px-2 pt-2"><BrandLockup light /></div>
          <SideNav items={items} badges={badges} />
        </div>
        {footer}
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-card/95 px-4 backdrop-blur lg:hidden">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open menu"><Menu className="size-5" /></Button>
            </DialogTrigger>
            <DialogContent side="left" className="flex flex-col justify-between bg-charcoal text-white [&>button]:text-white/70 [&>button]:hover:bg-white/10">
              <div className="space-y-8">
                <DialogTitle className="sr-only">Menu</DialogTitle>
                <DialogDescription className="sr-only">Coach navigation</DialogDescription>
                <div className="px-2 pt-2"><BrandLockup light /></div>
                <SideNav items={items} badges={badges} onNavigate={() => setOpen(false)} />
              </div>
              {footer}
            </DialogContent>
          </Dialog>
          <BrandLockup className="[&_svg]:size-8" />
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10"><InstallPrompt />{children}</main>
      </div>
    </div>
  );
}
