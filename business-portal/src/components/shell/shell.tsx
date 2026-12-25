"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search, UserRound } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { logout } from "@/lib/auth/actions";
import { ROLE_NAMES, type Access } from "@/lib/auth/access";
import { rememberUser } from "@/lib/drafts";
import { bottomNav, navFor } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { Mark } from "./mark";

const KEY = "sidebar-narrow";
const sub = (cb: () => void) => { addEventListener("storage", cb); return () => removeEventListener("storage", cb); };
const read = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
const on = (path: string, href: string) => path === href || path.startsWith(href + "/");

/** Only where it covers no figures or buttons. */
const QUICK_ON = ["/dashboard", "/transactions", "/more"];
export interface Quick { href: string; label: string }
export function Shell({ access, quick, children }: { access: Pick<Access, "permissions" | "name" | "fullName" | "role" | "businessId" | "userId">; quick: Quick[]; children: React.ReactNode }) {
  const path = usePathname(), router = useRouter();
  const narrow = useSyncExternalStore(sub, read, () => false);
  const [add, setAdd] = useState(false);
  useEffect(() => rememberUser(access.userId), [access.userId]);
  // "/" or Ctrl+K (Cmd+K on a Mac) opens the search, unless you are typing or a form is open
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null, typing = !!el?.closest("input, textarea, select, [contenteditable]"), k = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      if ((k || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) && !document.querySelector("[role=dialog]")) { e.preventDefault(); router.push("/search"); }
    };
    addEventListener("keydown", f); return () => removeEventListener("keydown", f);
  }, [router]);
  const nav = navFor(access), bottom = bottomNav(access);
  const toggle = () => { try { localStorage.setItem(KEY, narrow ? "0" : "1"); } catch { /* private mode */ } dispatchEvent(new Event("storage")); };
  return (
    <div data-biz={access.businessId} className="lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2">Skip to content</a>
      <aside className={cn("no-print sticky top-0 hidden h-dvh shrink-0 flex-col bg-brand text-white lg:flex", narrow ? "w-[4.5rem]" : "w-64")}>
        <div className="flex h-16 items-center gap-3 px-4"><Mark className="size-10 shrink-0" />{!narrow && <span className="min-w-0 truncate font-semibold">{access.name}</span>}</div>
        <div className="px-3 pb-2"><Link href="/search" title={narrow ? "Search" : undefined} aria-current={path === "/search" ? "page" : undefined} className={cn("flex min-h-10 items-center gap-3 rounded-lg bg-white/10 px-3 text-sm text-white/85 hover:bg-white/15", narrow && "justify-center")}><Search className="size-[1.125rem] shrink-0" aria-hidden />{narrow ? <span className="sr-only">Search</span> : <><span className="flex-1">Search</span><kbd className="rounded border border-white/25 px-1.5 font-sans text-[11px] text-white/70">/</kbd></>}</Link></div>
        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-3">
          {nav.map((n, i) => (
            <div key={n.href}>
              {!narrow && n.group && n.group !== nav[i - 1]?.group && <p className="px-3 pb-1 pt-4 text-[11px] font-medium text-white/60">{n.group}</p>}
              <Link href={n.href} title={narrow ? n.label : undefined} aria-current={on(path, n.href) ? "page" : undefined} className={cn("flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm", on(path, n.href) ? "bg-white/15 font-semibold shadow-[inset_3px_0_0_var(--gold)]" : "text-white/85 hover:bg-white/10", narrow && "justify-center")}>
                <n.icon className="size-[1.125rem] shrink-0" aria-hidden />{narrow ? <span className="sr-only">{n.label}</span> : n.label}
              </Link>
            </div>
          ))}
        </nav>
        <div className="border-t border-white/15 p-3 text-sm">
          <Link href="/profile" className="flex min-h-10 items-center gap-3 rounded-lg px-3 hover:bg-white/10"><UserRound className="size-[1.125rem] shrink-0" aria-hidden />{!narrow && <span className="min-w-0"><span className="block truncate">{access.fullName}</span><span className="block text-xs text-white/65">{ROLE_NAMES[access.role]}</span></span>}</Link>
          <form action={logout}><button className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 hover:bg-white/10"><LogOut className="size-[1.125rem] shrink-0" aria-hidden />{narrow ? <span className="sr-only">Sign out</span> : "Sign out"}</button></form>
          <button type="button" onClick={toggle} className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-white/75 hover:bg-white/10">{narrow ? <PanelLeftOpen className="size-[1.125rem]" aria-hidden /> : <PanelLeftClose className="size-[1.125rem]" aria-hidden />}{narrow ? <span className="sr-only">Make the menu wider</span> : "Make narrower"}</button>
        </div>
      </aside>
      <header className="no-print sticky top-0 z-30 bg-brand pt-[env(safe-area-inset-top,0px)] text-white lg:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 pl-4 pr-1.5 sm:px-6">
          <Link href={nav[0]?.href ?? "/more"} className="flex min-w-0 flex-1 items-center gap-2.5" aria-label={`${access.name}, start page`}><Mark className="size-10 shrink-0 rounded-lg" /><span className="min-w-0 truncate text-sm font-semibold">{access.name}</span></Link>
          <Link href="/search" className="flex size-11 items-center justify-center rounded-lg active:bg-white/15" aria-label="Search"><Search className="size-5" aria-hidden /></Link>
          <Link href="/profile" className="flex size-11 items-center justify-center rounded-lg active:bg-white/15" aria-label="Your profile"><UserRound className="size-5" aria-hidden /></Link>
        </div>
      </header>
      <div className="min-w-0 flex-1">
        <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-32 pt-5 sm:px-6 lg:pb-12 lg:pt-8">{children}</main>
      </div>
      {quick.length > 0 && QUICK_ON.includes(path) && (
        <>
          <button type="button" onClick={() => setAdd(true)} className="no-print fixed bottom-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] right-4 z-30 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg lg:bottom-6 lg:right-6" aria-label="Add something new"><Plus className="size-6" aria-hidden /></button>
          <Dialog open={add} onOpenChange={setAdd}><DialogContent title="Add"><div className="grid gap-2 pb-2">{quick.map((q) => <Link key={q.href} href={q.href} onClick={() => setAdd(false)} className="flex min-h-12 items-center rounded-lg border px-4 text-sm font-semibold hover:bg-muted">{q.label}</Link>)}</div></DialogContent></Dialog>
        </>
      )}
      <nav aria-label="Main" className="no-print safe-bottom fixed inset-x-0 bottom-0 z-40 border-t bg-card lg:hidden">
        <div className="grid grid-cols-5">
          {[...bottom.map((n) => ({ href: n.href, label: n.label, icon: n.icon })), { href: "/more", label: "More", icon: Menu }].map((n) => {
            const active = n.href === "/more" ? !bottom.some((b) => on(path, b.href)) : on(path, n.href);
            return <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={cn("flex h-16 min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}><span className={cn("flex h-7 w-12 items-center justify-center rounded-full", active && "bg-accent")}><n.icon className="size-5" aria-hidden /></span><span className="max-w-full truncate px-0.5">{n.label}</span></Link>;
          })}
        </div>
      </nav>
    </div>
  );
}
