"use client";
import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { rm, short } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface Series { key: string; name: string; color: string }
type Row = Record<string, string | number>;
const tick = { fontSize: 11, fill: "var(--muted-foreground)" };
function Tip({ active, payload, label }: { active?: boolean; label?: string; payload?: { name: string; value: number; color?: string; payload: Row; dataKey?: string }[] }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-md"><p className="font-semibold">{String(payload[0]!.payload.full ?? label)}</p>{payload.map((p) => <p key={p.name} className="mt-1 flex items-center gap-2"><span aria-hidden className="size-2 rounded-sm" style={{ background: p.color ?? String(p.payload.color ?? "var(--c1)") }} /><span className="text-muted-foreground">{p.name}</span><span className="num ml-auto pl-3 font-medium">{rm(p.value)}</span></p>)}</div>;
}
/** A framed chart with a legend (two or more series) and the same figures as a table. */
function Frame({ title, note, series, rows, label, children }: { title: string; note?: string; series: Series[]; rows: Row[]; label: string; children: React.ReactNode }) {
  const [table, setTable] = useState(false);
  return (
    <figure className="min-w-0 rounded-xl border bg-card p-4">
      <figcaption className="flex items-start justify-between gap-2"><div><h2 className="text-sm font-semibold">{title}</h2>{note && <p className="text-xs text-muted-foreground">{note}</p>}</div><button type="button" aria-pressed={table} onClick={() => setTable(!table)} className="-mr-2 -mt-2 min-h-11 shrink-0 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted">{table ? "Show chart" : "Show table"}</button></figcaption>
      {series.length > 1 && !table && <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{series.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</li>)}</ul>}
      {table ? <table className="mt-3 w-full text-xs"><thead><tr className="border-b text-left text-muted-foreground"><th className="py-1.5 font-medium">{label}</th>{series.map((s) => <th key={s.key} className="py-1.5 text-right font-medium">{s.name}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-b last:border-0"><td className="py-1.5">{String(r.full ?? r.label)}</td>{series.map((s) => <td key={s.key} className="num py-1.5 text-right">{rm(r[s.key]).replace("RM ", "")}</td>)}</tr>)}</tbody></table> : children}
    </figure>
  );
}
/** Months left to right. Two measures share one axis because both are RM. */
export function MonthChart({ title, note, series, rows }: { title: string; note?: string; series: Series[]; rows: Row[] }) {
  return (
    <Frame title={title} note={note} series={series} rows={rows} label="Month">
      <div className="mt-3 h-52" role="img" aria-label={`${title}, by month`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={rows} margin={{ top: 4, right: 0, bottom: 0, left: -8 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--border)" /><XAxis dataKey="label" tickLine={false} axisLine={false} tick={tick} interval="preserveStartEnd" minTickGap={6} /><YAxis tickLine={false} axisLine={false} tick={tick} width={44} tickFormatter={short} />
            <ReferenceLine y={0} stroke="var(--input)" /><Tooltip content={<Tip />} cursor={{ fill: "var(--muted)" }} />
            {series.map((s) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Frame>
  );
}
/** One balance over time. The red line is zero: below it there is not enough money. */
export function BalanceLine({ title, note, name, rows, label = "Week" }: { title: string; note?: string; name: string; rows: Row[]; label?: string }) {
  const low = Math.min(0, ...rows.map((r) => Number(r.balance)));
  return (
    <Frame title={title} note={note} series={[{ key: "balance", name, color: "var(--c1)" }]} rows={rows} label={label}>
      <div className="mt-3 h-56" role="img" aria-label={title}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={rows} margin={{ top: 6, right: 6, bottom: 0, left: -4 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" /><XAxis dataKey="label" tickLine={false} axisLine={false} tick={tick} interval="preserveStartEnd" minTickGap={14} /><YAxis tickLine={false} axisLine={false} tick={tick} width={48} tickFormatter={short} domain={[low, "auto"]} />
            <ReferenceLine y={0} stroke={low < 0 ? "var(--destructive)" : "var(--input)"} /><Tooltip content={<Tip />} cursor={{ stroke: "var(--input)" }} />
            <Area type="linear" dataKey="balance" name={name} stroke="var(--c1)" strokeWidth={2} fill="var(--c1)" fillOpacity={0.12} dot={false} activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Frame>
  );
}
/** Sizes compared, one bar per name, with the amount written next to it. */
export function RankBars({ title, note, rows, name }: { title: string; note?: string; rows: { label: string; value: number; color?: string }[]; name: string }) {
  const data = rows.map((r) => ({ ...r, full: r.label })), max = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return (
    <Frame title={title} note={note} series={[{ key: "value", name, color: "var(--c1)" }]} rows={data} label="Name">
      {rows.length ? <ul className="mt-3 space-y-3">{rows.map((r) => <li key={r.label} className="text-sm" title={`${r.label}: ${rm(r.value)}`}><div className="flex justify-between gap-3"><span className="min-w-0 truncate">{r.label}</span><span className="num shrink-0 font-medium">{rm(r.value)}</span></div><div className="mt-1 h-2.5"><div className={cn("h-full rounded-r", r.value <= 0 && "opacity-40")} style={{ width: `${Math.max((Math.abs(r.value) / max) * 100, 0.6)}%`, background: r.color ?? "var(--c1)" }} /></div></li>)}</ul> : <p className="py-10 text-center text-sm text-muted-foreground">Nothing in this period.</p>}
    </Frame>
  );
}
