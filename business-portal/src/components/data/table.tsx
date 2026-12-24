import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface Col<T> { label: string; cell: (r: T) => React.ReactNode; num?: boolean; /** Place on the phone card. */ on?: "title" | "value" | "sub" | "meta" | "none"; wide?: boolean }

/** A table on larger screens and a list of cards on phones: never a sideways scroll. */
export function DataTable<T>({ rows, cols, href, id, empty = "Nothing here yet.", label }: { rows: T[]; cols: Col<T>[]; href?: (r: T) => string | null; id: (r: T) => string; empty?: React.ReactNode; label: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const at = (p: Col<T>["on"]) => cols.filter((c) => (c.on ?? "meta") === p);
  return (
    <>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card md:hidden" aria-label={label}>
        {rows.map((r) => {
          const to = href?.(r);
          const body = (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{at("title").map((c) => <span key={c.label} className="block">{c.cell(r)}</span>)}</div>
                <div className="num shrink-0 text-right font-semibold">{at("value").map((c) => <span key={c.label} className="block">{c.cell(r)}</span>)}</div>
              </div>
              {at("sub").length > 0 && <div className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">{at("sub").map((c) => <span key={c.label} className="block">{c.cell(r)}</span>)}</div>}
              {at("meta").length > 0 && <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">{at("meta").map((c) => { const x = c.cell(r); return x === null || x === "" || x === undefined ? null : <span key={c.label}>{x}</span>; })}</div>}
            </>
          );
          return <li key={id(r)}>{to ? <Link href={to} className="block px-4 py-3.5 active:bg-muted">{body}</Link> : <div className="px-4 py-3.5">{body}</div>}</li>;
        })}
      </ul>
      <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
        <table className="w-full text-sm" aria-label={label}>
          <thead className="border-b bg-muted/60 text-left text-xs text-muted-foreground"><tr>{cols.map((c) => <th key={c.label} scope="col" className={cn("px-4 py-2.5 font-semibold", c.num && "text-right", c.wide && "hidden xl:table-cell")}>{c.label}</th>)}</tr></thead>
          <tbody className="divide-y">
            {rows.map((r) => {
              const to = href?.(r);
              return <tr key={id(r)} className={cn(to && "relative hover:bg-muted/50")}>{cols.map((c, i) => <td key={c.label} className={cn("px-4 py-3 align-top", c.num && "num text-right", c.wide && "hidden xl:table-cell")}>{to && i === 0 ? <Link href={to} className="font-medium after:absolute after:inset-0">{c.cell(r)}</Link> : c.cell(r)}</td>)}</tr>;
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export const Empty = ({ children }: { children: React.ReactNode }) => <div className="rounded-xl border border-dashed bg-card px-5 py-10 text-center text-sm text-muted-foreground">{children}</div>;

export function PageHead({ title, sub, back, children }: { title: React.ReactNode; sub?: React.ReactNode; back?: { href: string; label: string }; children?: React.ReactNode }) {
  return (
    <header className="mb-5">
      {back && <Link href={back.href} className="-ml-1 mb-1 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden />{back.label}</Link>}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0"><h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>{sub && <div className="mt-1 text-sm text-muted-foreground">{sub}</div>}</div>
        {children && <div className="flex w-full flex-wrap gap-2 sm:w-auto [&>*]:grow sm:[&>*]:grow-0">{children}</div>}
      </div>
    </header>
  );
}

/** Tabs are links, so each has its own address and the back button works. They wrap instead of scrolling. */
export function Tabs({ tabs, current, base }: { tabs: [string, string][]; current: string; base: string }) {
  return (
    <nav aria-label="Sections" className="mb-4 flex flex-wrap gap-1.5">
      {tabs.map(([k, l]) => <Link key={k} href={k ? `${base}?tab=${k}` : base} aria-current={k === current ? "page" : undefined} className={cn("inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-medium", k === current ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>{l}</Link>)}
    </nav>
  );
}

export function Pager({ page, size, total, params, base }: { page: number; size: number; total: number; params: Record<string, string | undefined>; base: string }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  const to = (n: number) => { const s = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v && k !== "page") s.set(k, v); if (n > 1) s.set("page", String(n)); return `${base}?${s}`; };
  const link = buttonVariants({ variant: "outline", size: "sm" });
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3 text-sm">
      {page > 1 ? <Link className={link} href={to(page - 1)}><ChevronLeft aria-hidden /> Newer</Link> : <span className="w-20" />}
      <span className="text-muted-foreground">Page {page} of {pages}</span>
      {page < pages ? <Link className={link} href={to(page + 1)}>Older <ChevronRight aria-hidden /></Link> : <span className="w-20" />}
    </nav>
  );
}

export function Section({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={cn("mt-7", className)}><div className="mb-2.5 flex min-h-9 flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">{title}</h2>{action}</div>{children}</section>;
}
/** Label and value pairs. */
export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false);
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 rounded-xl border bg-card p-4 text-sm lg:grid-cols-4">{shown.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 font-medium tabular-nums [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>;
}
export function Stat({ label, value, note, href, tone }: { label: string; value: React.ReactNode; note?: React.ReactNode; href?: string; tone?: "bad" }) {
  const body = <><p className="text-xs font-medium text-muted-foreground">{label}</p><p className={cn("num mt-1 text-lg font-semibold tracking-tight min-[400px]:text-xl", tone === "bad" && "text-destructive")}>{value}</p>{note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}</>;
  const cls = "block min-w-0 rounded-xl border bg-card p-3.5 sm:p-4";
  return href ? <Link href={href} className={cn(cls, "hover:border-ring")}>{body}</Link> : <div className={cls}>{body}</div>;
}
