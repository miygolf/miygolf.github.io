import Image from "next/image";

import { cn } from "@/lib/utils";

/** The MYGT logo (same artwork as the home-screen icon). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <Image
      src="/icons/icon-192.png"
      alt="MYGT"
      width={96}
      height={96}
      unoptimized
      priority
      className={cn("size-10 rounded-xl border border-border object-cover", className)}
    />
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
