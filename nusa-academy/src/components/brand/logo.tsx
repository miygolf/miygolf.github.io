import { academyName, splitName } from "@/lib/academy";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { RIISE_MARK, RIISE_WORD } from "./riise-paths";

const RIISE_ORANGE = "#f3743d";

function RiiseMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("h-9 w-9", className)} aria-hidden="true">
      <rect width="48" height="48" rx="12" fill={RIISE_ORANGE} />
      <path transform="translate(7.4 6.8) scale(0.26)" fill="#ffffff" fillRule="evenodd" d={RIISE_MARK} />
    </svg>
  );
}

/** Brand mark. NUSA: a ball flight arc rising to a dot — the journey from Nurture to Achieve. */
export function LogoMark({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  if (BRAND.id === "riise") return <RiiseMark className={className} />;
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

/** Wordmark from the academy name in Settings. `onDark` for black surfaces (sidebar, hero), otherwise for light surfaces. */
export async function Logo({ className, onDark = false, compact = false }: { className?: string; onDark?: boolean; compact?: boolean }) {
  const { mark, line } = splitName(await academyName());
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <LogoMark inverted={onDark} />
      {!compact && (
        <span className="leading-none">
          {BRAND.id === "riise" && mark === "RIISE" ? (
            <svg viewBox="0 0 432 77" className="block h-[1.05rem] w-auto" role="img" aria-label="RIISE">
              <path fill={RIISE_ORANGE} fillRule="evenodd" d={RIISE_WORD} />
            </svg>
          ) : (
            <span className={cn("block text-[1.05rem] font-semibold tracking-[0.32em]", onDark ? "text-white" : "text-ink")}>{mark}</span>
          )}
          {line && (
            <span className={cn("mt-1 block text-[0.6rem] font-medium uppercase tracking-[0.28em]", onDark ? "text-silver" : "text-slate")}>
              {line}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
