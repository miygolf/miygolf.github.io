"use client";
import { useState } from "react";

/**
 * Small, dependency-free charts for the reports page. One series each, so no
 * legend: the card title says what is plotted. Marks in the series colour,
 * text in text colours, hairline grid, hover/focus tooltip on every mark, and
 * every value is also in a table next to the chart.
 */
const SERIES = "#257de0";

/** A clean step for four gridlines; whole numbers for counts. */
function niceStep(max: number, whole: boolean) {
  const raw = Math.max(max / 4, whole ? 1 : 0.01);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) {
    const step = m * mag;
    if (whole && !Number.isInteger(step)) continue;
    if (step >= raw) return step;
  }
  return 10 * mag;
}
const compact = new Intl.NumberFormat("en-MY", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-MY");
const tick = (n: number) => (n >= 10000 ? compact.format(n) : full.format(n));

export type Point = { label: string; value: number; tip: string };

export function ColumnChart({ data, label, money = false, empty }: { data: Point[]; label: string; money?: boolean; empty: string }) {
  const [active, setActive] = useState<number | null>(null);
  const top = Math.max(0, ...data.map((d) => d.value));
  if (top === 0) return <p className="grid h-48 place-items-center rounded-xl bg-paper text-sm text-slate">{empty}</p>;
  const step = niceStep(top, !money);
  const max = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);
  const every = Math.max(1, Math.ceil(data.length / 8));
  const peak = data.reduce((best, d, i) => (d.value > (data[best]?.value ?? -1) ? i : best), 0);
  const fmt = (n: number) => (money ? `RM ${tick(n)}` : tick(n));

  return (
    <figure aria-label={label} className="select-none">
      <div className="relative ml-12 h-48">
        {ticks.map((t) => (
          <div key={t} className="absolute inset-x-0 border-t border-mist" style={{ bottom: `${(t / max) * 100}%` }} aria-hidden="true">
            <span className="absolute -left-12 w-10 -translate-y-1/2 text-right text-[0.7rem] tabular-nums text-slate">{fmt(t)}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex items-end gap-0.5">
          {data.map((d, i) => {
            const h = (d.value / max) * 100;
            return (
              <div
                key={d.label}
                tabIndex={0}
                role="img"
                aria-label={d.tip}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="relative flex h-full min-w-0 flex-1 items-end justify-center rounded outline-none focus-visible:bg-paper"
              >
                {d.value > 0 && <div className="w-full max-w-6 rounded-t-[4px]" style={{ height: `${h}%`, background: SERIES }} />}
                {i === peak && d.value > 0 && active === null && (
                  <span className="pointer-events-none absolute text-[0.7rem] font-medium tabular-nums text-ink" style={{ bottom: `calc(${h}% + 4px)` }}>
                    {money ? `RM ${compact.format(d.value)}` : full.format(d.value)}
                  </span>
                )}
                {active === i && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg border border-mist bg-white px-2.5 py-1.5 text-xs shadow-[var(--shadow-pop)]"
                    style={{ bottom: `calc(${Math.min(h, 80)}% + 8px)` }}
                  >
                    {d.tip}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="ml-12 mt-1.5 flex gap-0.5" aria-hidden="true">
        {data.map((d, i) => (
          <span key={d.label} className="min-w-0 flex-1 overflow-visible text-center text-[0.65rem] whitespace-nowrap text-slate">
            {i % every === 0 ? d.label : ""}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** Horizontal bars for a few named amounts (value at the bar's tip). */
export function BarList({ rows, label }: { rows: { name: string; value: number; tip: string }[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul aria-label={label} className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[7rem_1fr] items-center gap-3 text-sm" title={r.tip}>
          <span className="truncate text-slate">{r.name}</span>
          <span className="flex items-center gap-2">
            {r.value > 0 && <span className="h-3 rounded-r-[4px]" style={{ width: `${(r.value / max) * 85}%`, background: SERIES }} aria-hidden="true" />}
            <span className="tabular-nums font-medium">{full.format(r.value)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
