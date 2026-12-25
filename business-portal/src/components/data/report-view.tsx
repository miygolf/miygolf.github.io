import Link from "next/link";
import type { RCol, RRow, RSection } from "@/lib/reports";
import { amount, qty } from "@/lib/money";
import { day } from "@/lib/dates";
import { cn } from "@/lib/utils";
const show = (v: string | number | null, k: string) => (v === null || v === "" ? "" : k === "money" ? amount(v) : k === "qty" ? qty(v) : k === "pct" ? `${Number(v)}%` : k === "date" ? day(String(v)) : String(v));
const num = (k: string) => k === "money" || k === "qty" || k === "pct";
function PhoneRow({ cols, r }: { cols: RCol[]; r: RRow }) {
  // two columns: label and amount. More: the first text is the title, the last figure the value, the rest below with its name.
  const text = (skip: boolean) => cols.findIndex((c, i) => c.kind === "text" && r.cells[i] && !(skip && ["Code", "SKU", "Number"].includes(c.label))), first = text(true) >= 0 ? text(true) : text(false), last = cols.length - 1 - [...cols].reverse().findIndex((c, i) => num(c.kind) && r.cells[cols.length - 1 - i] !== null && r.cells[cols.length - 1 - i] !== ""), has = cols.some((c, i) => num(c.kind) && r.cells[i] !== null && r.cells[i] !== "");
  const rest = cols.map((c, i) => ({ c, i })).filter(({ i }) => i !== first && !(has && i === last) && r.cells[i] !== null && r.cells[i] !== "" && !(cols.length > 8 && num(cols[i]!.kind) && Number(r.cells[i]) === 0)); // twelve months: only those with something in them
  return <><div className="flex justify-between gap-3"><span className="min-w-0 [overflow-wrap:anywhere]">{r.cells[first]}</span>{has && <span className="num shrink-0">{show(r.cells[last] ?? null, cols[last]!.kind)}</span>}</div>{rest.length > 0 && <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs font-normal text-muted-foreground">{rest.map(({ c, i }) => <span key={i} className="num">{num(c.kind) ? `${c.label} ${show(r.cells[i]!, c.kind)}` : show(r.cells[i]!, c.kind)}</span>)}</div>}</>;
}
export function ReportSection({ s }: { s: RSection }) {
  const many = s.cols.length > 8, pad = many ? "px-1.5 first:pl-3 last:pr-3" : "px-4"; // twelve months have to fit next to each other
  const style = (r: RRow) => cn(r.level === "head" && "bg-muted/60 text-xs font-semibold text-muted-foreground", r.level === "total" && "font-semibold");
  return (
    <section className="mt-5 first:mt-0">{s.title && <h2 className="mb-2 text-base font-semibold">{s.title}</h2>}
      {!s.rows.length ? <p className="rounded-xl border border-dashed bg-card px-4 py-8 text-center text-sm text-muted-foreground">Nothing in this period.</p> : <>
        <ul className="divide-y overflow-hidden rounded-xl border bg-card text-sm md:hidden">{s.rows.map((r, i) => <li key={i} className={style(r)} data-code={r.code}>{r.href ? <Link href={r.href} className="block px-4 py-2.5 active:bg-muted"><PhoneRow cols={s.cols} r={r} /></Link> : <div className="px-4 py-2.5"><PhoneRow cols={s.cols} r={r} /></div>}</li>)}</ul>
        <div className="hidden overflow-x-auto rounded-xl border bg-card md:block"><table className={cn("w-full", many ? "text-xs" : "text-sm")}><thead className="border-b bg-muted/60 text-xs text-muted-foreground"><tr>{s.cols.map((c) => <th key={c.label} scope="col" className={cn(pad, "py-2.5 text-left font-semibold", num(c.kind) && "text-right")}>{c.label}{c.kind === "money" && c.label === "Amount" && " (RM)"}</th>)}</tr></thead>
          <tbody className="divide-y">{s.rows.map((r, i) => <tr key={i} className={cn(style(r), r.href && "relative hover:bg-muted/50")} data-code={r.code}>{r.cells.map((c, j) => <td key={j} className={cn(pad, "py-2 align-top", num(s.cols[j]!.kind) && "num text-right", s.cols[j]!.kind === "date" && "whitespace-nowrap")}>{r.href && j === 0 ? <Link href={r.href} className="after:absolute after:inset-0">{show(c, s.cols[j]!.kind)}</Link> : show(c, s.cols[j]!.kind)}</td>)}</tr>)}</tbody></table></div></>}
    </section>
  );
}
