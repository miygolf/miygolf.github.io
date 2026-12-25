"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { PERIODS } from "@/lib/dates";
import { cn } from "@/lib/utils";

export interface FilterSelect { name: string; label: string; options: [string, string][]; all?: string; /** Shown while the address names none. */ start?: string }

/** Filters live in the address, so a filtered page can be shared, bookmarked and exported. */
export function Filters({ search, selects = [], period, from, to, asOf, focus }: { search?: string; focus?: boolean; selects?: FilterSelect[]; period?: string; from?: string; to?: string; asOf?: string }) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const first = useRef(true);
  const set = (o: Record<string, string>) => { const n = new URLSearchParams(sp.toString()); n.delete("page"); n.delete("new"); for (const [k, v] of Object.entries(o)) { if (v) n.set(k, v); else n.delete(k); } start(() => router.replace(`${path}?${n}`, { scroll: false })); };
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => { if (q !== (sp.get("q") ?? "")) set({ q }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  return (
    <div className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center" role="search">
      {search !== undefined && <div className="relative col-span-2 sm:w-72"><Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" aria-hidden /><Input name="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={search} aria-label={search} className="pl-9" type="search" autoFocus={focus} /></div>}
      {period !== undefined && <Select name="p" aria-label="Period" className="sm:w-44" value={period === "all" ? "" : period} onChange={(e) => set(e.target.value === "custom" ? { p: "custom", from: from ?? "", to: to ?? "" } : { p: e.target.value, from: "", to: "" })}>{period === "all" || sp.get("p") ? <option value="">Any date</option> : null}{PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
      {selects.map((s, i) => <Select key={s.name} name={s.name} aria-label={s.label} className={cn("sm:w-48", i === selects.length - 1 && (selects.length + (period === undefined ? 0 : 1)) % 2 === 1 && "max-sm:col-span-2")} value={sp.get(s.name) ?? s.start ?? ""} onChange={(e) => set({ [s.name]: e.target.value })}>{s.all !== undefined && <option value="">{s.all}</option>}{s.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>)}
      {period === "custom" && <><Input type="date" aria-label="From" className="sm:w-40" value={from} onChange={(e) => e.target.value && set({ p: "custom", from: e.target.value, to: to ?? "" })} /><Input type="date" aria-label="To" className="sm:w-40" value={to} onChange={(e) => e.target.value && set({ p: "custom", from: from ?? "", to: e.target.value })} /></>}
      {asOf !== undefined && <Input type="date" aria-label="As at" className="sm:w-40" value={asOf} onChange={(e) => e.target.value && set({ to: e.target.value })} />}
      {pending && <Loader2 className="size-4 animate-spin self-center text-muted-foreground" aria-label="Loading" />}
    </div>
  );
}
