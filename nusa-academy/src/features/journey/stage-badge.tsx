import { JOURNEY_STAGES } from "@/components/brand/stages";
import { cn } from "@/lib/utils";

/** Tone by position on the journey (colours in globals.css). */
const TONES = ["bg-stage-1", "bg-stage-2", "bg-stage-3", "bg-stage-4", "bg-stage-5"];
const COLS = JOURNEY_STAGES.length === 5 ? "grid-cols-5" : "grid-cols-4";

export function StageBadge({ stage }: { stage: string }) {
  const i = JOURNEY_STAGES.findIndex((x) => x.key === stage);
  const s = JOURNEY_STAGES[i];
  if (!s) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-mist bg-white px-2 py-0.5 text-xs font-medium">
      <span className={cn("grid h-4 w-4 place-items-center rounded-full text-[0.6rem] text-white", TONES[i])}>{s.letter}</span>
      {s.name}
    </span>
  );
}

/** The journey stages as a progress rail; `current` highlights where the golfer is. */
export function JourneyRail({ current }: { current?: string | null }) {
  const idx = JOURNEY_STAGES.findIndex((s) => s.key === current);
  return (
    <ol className={cn("grid gap-2", COLS)}>
      {JOURNEY_STAGES.map((s, i) => {
        const reached = idx >= 0 && i <= idx;
        return (
          <li key={s.key}>
            <div className={cn("h-1.5 rounded-full", reached ? "bg-accent" : "bg-mist")} />
            <p className={cn("mt-2 truncate text-[0.7rem] font-semibold sm:text-xs", reached ? "text-ink" : "text-slate")}>
              <span className="hidden sm:inline">{s.letter} · </span>
              {s.name}
            </p>
            <p className="hidden text-[0.7rem] text-slate sm:block">{s.line}</p>
          </li>
        );
      })}
    </ol>
  );
}
