import { useId } from "react";
import { cn } from "@/lib/utils";

/** NUSA mark: a ball flight arc rising to a dot — the journey from Nurture to Achieve.
 *  Same as the app icon (public/icons/icon.svg): black tile, silver arc and ball. */
export function LogoMark({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  // A unique gradient id per logo: several logos can be on one page, some hidden.
  const id = `nusa-silver-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg viewBox="0 0 48 48" className={cn("h-9 w-9", className)} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="48" x2="48" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8e949e" />
          <stop offset="0.55" stopColor="#f1f2f4" />
          <stop offset="1" stopColor="#b9bec7" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="10.5" fill="#0a0a0b" />
      {onDark && <rect x="0.5" y="0.5" width="47" height="47" rx="10" fill="none" stroke="#ffffff" strokeOpacity="0.16" />}
      <path d="M11.25 34.9 C 16.9 18.4, 28.1 12, 36.75 13.7" fill="none" stroke={`url(#${id})`} strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="37.1" cy="13.7" r="3.2" fill={`url(#${id})`} />
    </svg>
  );
}

/** Wordmark. `onDark` for black surfaces (sidebar, hero), otherwise for light surfaces. */
export function Logo({ className, onDark = false, compact = false }: { className?: string; onDark?: boolean; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <LogoMark onDark={onDark} />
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
