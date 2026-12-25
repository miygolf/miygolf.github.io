import { rm } from "@/lib/money";
import { pace } from "@/lib/plan";
import { cn } from "@/lib/utils";
/** What is reached of a monthly target, with a mark where the month is today. Good is more income, or less spending. */
export function TargetBar({ name, kind, actual, target, gone, days, usual }: { name: string; kind: "revenue" | "expense"; actual: number; target: number; gone: number; days: number; usual?: number }) {
  const p = pace(actual.toFixed(2), target.toFixed(2)), time = Math.round((gone / days) * 100), over = p > 100, spend = kind === "expense";
  const word = !target ? "No target yet" : spend ? (over ? `${rm((actual - target).toFixed(2))} over the limit` : `${rm((target - actual).toFixed(2))} left`) : p >= 100 ? "Reached" : gone < days ? (p >= time ? "On the way" : `${rm((target - actual).toFixed(2))} to go`) : `${rm((target - actual).toFixed(2))} short`;
  return (
    <div data-target={name}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm"><span className="min-w-0 font-medium">{name}</span><span className="num shrink-0"><b className="font-semibold">{rm(actual)}</b>{target > 0 && <span className="text-muted-foreground"> of {rm(target)}</span>}</span></div>
      {target > 0 && <div className="relative mt-1.5 h-2.5 rounded-full bg-muted" role="img" aria-label={`${p}% of the target, ${time}% of the month has passed`}><div className={cn("h-full rounded-full", spend && over ? "bg-destructive" : spend && p > time + 10 && gone < days ? "bg-gold" : "bg-primary")} style={{ width: `${Math.max(0, Math.min(100, p))}%` }} />{gone < days && <span className="absolute -inset-y-0.5 w-0.5 rounded bg-foreground/60" style={{ left: `${time}%` }} />}</div>}
      <p className={cn("mt-1 flex justify-between gap-3 text-xs text-muted-foreground", spend && over && target > 0 && "font-medium text-destructive")}><span>{word}</span>{usual !== undefined && usual > 0 && <span className="num font-normal text-muted-foreground">Usually {rm(usual)}</span>}</p>
    </div>
  );
}
