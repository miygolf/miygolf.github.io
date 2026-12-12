import { cn } from "@/lib/utils";

/** NUSA mark: a ball flight arc rising to a dot — the journey from Nurture to Achieve. */
export function LogoMark({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  // Solid colours (no gradient ids): several logos can be on one page, some hidden.
  const bg = inverted ? "#ffffff" : "#0a0a0b";
  const fg = inverted ? "#0a0a0b" : "#d3d7dd";
  return (
    <svg viewBox="0 0 48 48" className={cn("h-9 w-9", className)} aria-hidden="true">
      <rect width="48" height="48" rx="12" fill={bg} />
      <path d="M10 36 C 16 18, 28 11, 37 13" fill="none" stroke={fg} strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="37.5" cy="13" r="3.6" fill={fg} />
      <path d="M9 38.5 H 39" stroke={fg} strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}

/** Wordmark. `onDark` for black surfaces (sidebar, hero), otherwise for light surfaces. */
export function Logo({ className, onDark = false, compact = false }: { className?: string; onDark?: boolean; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <LogoMark inverted={onDark} />
      {!compact && (
        <span className="leading-none">
          <span className={cn("block text-[1.05rem] font-semibold tracking-[0.32em]", onDark ? "text-white" : "text-ink")}>NUSA</span>
          <span className={cn("mt-1 block text-[0.6rem] font-medium uppercase tracking-[0.28em]", onDark ? "text-silver" : "text-slate")}>
            Golf Academy
          </span>
        </span>
      )}
    </span>
  );
}

export const NUSA_STAGES = [
  { key: "nurture", letter: "N", name: "Nurture", line: "Assess, listen, set goals" },
  { key: "understand", letter: "U", name: "Understand", line: "Diagnose the swing and game" },
  { key: "strengthen", letter: "S", name: "Strengthen", line: "Drills, practice, training" },
  { key: "achieve", letter: "A", name: "Achieve", line: "Milestones on the course" },
] as const;
