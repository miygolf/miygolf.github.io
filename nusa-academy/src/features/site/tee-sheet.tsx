"use client";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";

export type SheetRow = { key: string; time: string; coach: string; place: string; href: string; note: string | null };
export type SheetDay = { ymd: string; label: string; long: string; rows: SheetRow[]; more: number };

/** The home page's tee sheet: free lesson times by day. The first day with times is open. */
export function TeeSheet({ days, moreHref }: { days: SheetDay[]; moreHref: string }) {
  const [open, setOpen] = useState(() => Math.max(0, days.findIndex((d) => d.rows.length > 0)));
  const day = days[open]!;
  return (
    <div>
      <div className="flex gap-1 overflow-x-auto px-3 pt-3 [scrollbar-width:none]" role="group" aria-label="Day">
        {days.map((d, i) => (
          <button
            key={d.ymd}
            type="button"
            aria-pressed={i === open}
            onClick={() => setOpen(i)}
            className={cn(
              "min-w-[3.4rem] flex-1 rounded-lg px-1.5 py-2 text-center text-sm leading-tight whitespace-nowrap transition-colors",
              i === open ? "bg-ink font-medium text-white" : d.rows.length ? "text-ink hover:bg-mist" : "text-slate hover:bg-mist",
            )}
          >
            {d.label}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="min-h-[18.5rem] lg:min-h-[13.5rem]">
        <h3 className="px-5 pb-1 pt-4 text-sm font-medium text-slate">{day.long}</h3>
        {day.rows.length === 0 ? (
          <p className="px-5 py-3 text-[0.95rem]">Nothing free on this day. Try another one.</p>
        ) : (
          <ul className="lg:grid lg:grid-cols-2 lg:gap-x-6 lg:px-2">
            {day.rows.map((r) => (
              <li key={r.key} className="border-b border-mist last:border-0 max-lg:[&:nth-child(n+5)]:hidden">
                <Link href={r.href} prefetch={false} className="group grid grid-cols-[6rem_1fr_auto] items-baseline gap-x-2 px-5 py-2.5 hover:bg-paper">
                  <span className="text-lg font-semibold tabular-nums tracking-tight">{r.time}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.coach}</span>
                    <span className="block truncate text-sm text-slate">{r.place}</span>
                  </span>
                  <span className="text-sm font-medium underline decoration-silver underline-offset-4 group-hover:decoration-ink">{r.note ?? "Book"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Link href={`${moreHref}&date=${day.ymd}`} className="block rounded-b-2xl border-t border-mist px-5 py-3.5 text-sm font-medium hover:bg-paper">
        {day.more > 0 ? `All ${day.more + day.rows.length} times on this day, and other lessons` : "Other lessons, places and weeks"}
      </Link>
    </div>
  );
}
