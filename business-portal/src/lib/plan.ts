// The money ahead, week by week: only what is already known. New sales and unplanned costs are not guessed.
import { addDays } from "./dates";
import { fromSen, toSen, type Num } from "./money";

export interface PlanEvent { date: string; kind: "invoice" | "purchase" | "expense" | "regular"; id: string; label: string; number: string; amount: Num }
export interface Week { start: string; end: string; in: number; out: number; balance: number }

/** Weeks of seven days from today. Amounts in RM as numbers for the chart, added up in whole sen. */
export function weeks(today: string, to: string, cash: Num, events: PlanEvent[]): { weeks: Week[]; low: { date: string; balance: number } } {
  let sen = toSen(cash) ?? 0, low = { date: today, sen }; const out: Week[] = [], byDay = [...events].sort((a, b) => a.date.localeCompare(b.date));
  // The lowest point is looked for day by day, with everything of one day together.
  let run = sen; for (let i = 0; i < byDay.length;) { const d = byDay[i]!.date; while (i < byDay.length && byDay[i]!.date === d) run += toSen(byDay[i++]!.amount) ?? 0; if (run < low.sen) low = { date: d, sen: run }; }
  for (let s = today; s <= to; s = addDays(s, 7)) {
    const e = addDays(s, 6) < to ? addDays(s, 6) : to; let plus = 0, minus = 0;
    for (const x of byDay) if (x.date >= s && x.date <= e) { const v = toSen(x.amount) ?? 0; if (v > 0) plus += v; else minus -= v; }
    sen += plus - minus; out.push({ start: s, end: e, in: plus / 100, out: minus / 100, balance: sen / 100 });
  }
  return { weeks: out, low: { date: low.date, balance: Number(fromSen(low.sen)) } };
}
/** How far a month is, against how much of the target is reached: both in percent. */
export const pace = (actual: Num, target: Num) => { const t = toSen(target) ?? 0; return t > 0 ? Math.round(((toSen(actual) ?? 0) / t) * 100) : 0; };
export const EVERY: [string, string][] = [["1", "Every month"], ["2", "Every 2 months"], ["3", "Every 3 months"], ["6", "Every 6 months"], ["12", "Every year"]];
