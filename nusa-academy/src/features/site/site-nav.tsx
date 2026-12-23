"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type NavLink = { href: string; label: string };

const active = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

export function DesktopNav({ links }: { links: NavLink[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="hidden items-center gap-7 lg:flex">
      {links.map((l) => (
        <Link key={l.href} href={l.href} aria-current={active(path, l.href) ? "page" : undefined} className={cn("text-[0.95rem] hover:text-white", active(path, l.href) ? "text-white" : "text-silver")}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** Phone menu. A native <details>, so it also opens before the scripts have loaded; it closes after a tap on a link. */
export function PhoneMenu({ links, whatsapp }: { links: NavLink[]; whatsapp: string | null }) {
  const path = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.open) {
        ref.current.open = false;
        ref.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <details ref={ref} className="group lg:hidden">
      <summary className="flex h-11 cursor-pointer list-none items-center rounded-xl border border-steel px-4 text-[0.95rem] text-white [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">Menu</span>
        <span className="hidden group-open:inline">Close</span>
      </summary>
      <nav aria-label="Main" className="absolute inset-x-0 top-full z-20 border-b border-steel bg-ink px-5 pb-6 pt-2 shadow-[var(--shadow-pop)]">
        <ul>
          {links.map((l) => (
            <li key={l.href} className="border-b border-steel last:border-0">
              <Link href={l.href} aria-current={active(path, l.href) ? "page" : undefined} className="block py-4 text-xl font-medium tracking-tight text-white" onClick={() => ref.current && (ref.current.open = false)}>
                {l.label}
              </Link>
            </li>
          ))}
          {whatsapp && (
            <li>
              <a href={whatsapp} className="block py-4 text-xl font-medium tracking-tight text-white">Ask on WhatsApp</a>
            </li>
          )}
        </ul>
      </nav>
    </details>
  );
}
