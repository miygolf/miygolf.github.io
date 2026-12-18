import { cn } from "@/lib/utils";

/** Simple flag-and-ball mark in the brand colours. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("size-10", className)} role="img" aria-label="Iqbal Yusoff Golf">
      <rect width="48" height="48" rx="12" fill="#1f4d3a" />
      <path d="M17 36V11l14 6.5L17 24" fill="#c4e456" />
      <rect x="16" y="10" width="2" height="26" rx="1" fill="#fff" />
      <path d="M9 38c5-2.4 10-3 15-3s10 .6 15 3" stroke="#c9ced1" strokeWidth="2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function BrandLockup({ className, light = false }: { className?: string; light?: boolean }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <LogoMark />
      <div className="leading-tight">
        <div className={cn("text-[15px] font-semibold tracking-tight", light ? "text-white" : "text-foreground")}>Iqbal Yusoff</div>
        <div className={cn("text-xs", light ? "text-white/70" : "text-muted-foreground")}>Personal Golf Coach</div>
      </div>
    </div>
  );
}
