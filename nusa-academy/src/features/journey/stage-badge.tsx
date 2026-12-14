import { NUSA_STAGES } from "@/components/brand/stages";
import { cn } from "@/lib/utils";

const TONE: Record<string, string> = {
  nurture: "bg-nurture",
  understand: "bg-understand",
  strengthen: "bg-strengthen",
  achieve: "bg-achieve",
};

export function StageBadge({ stage }: { stage: string }) {
  const s = NUSA_STAGES.find((x) => x.key === stage);
  if (!s) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-mist bg-white px-2 py-0.5 text-xs font-medium">
      <span className={cn("grid h-4 w-4 place-items-center rounded-full text-[0.6rem] text-white", TONE[stage])}>{s.letter}</span>
      {s.name}
    </span>
  );
}

/** The four NUSA stages as a progress rail; `current` highlights where the golfer is. */
export function JourneyRail({ current }: { current?: string | null }) {
  const idx = NUSA_STAGES.findIndex((s) => s.key === current);
  return (
    <ol className="grid grid-cols-4 gap-2">
      {NUSA_STAGES.map((s, i) => {
        const reached = idx >= 0 && i <= idx;
        return (
          <li key={s.key}>
            <div className={cn("h-1.5 rounded-full", reached ? "bg-ink" : "bg-mist")} />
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
