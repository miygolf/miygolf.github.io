import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "dark" | "success" | "warning" | "danger" | "info" | "silver";

const tones: Record<Tone, string> = {
  neutral: "bg-paper text-slate border-mist",
  dark: "bg-ink text-white border-ink",
  success: "bg-success-soft text-success border-success/15",
  warning: "bg-warning-soft text-warning border-warning/15",
  danger: "bg-danger-soft text-danger border-danger/15",
  info: "bg-info-soft text-info border-info/15",
  silver: "bg-gradient-to-b from-white to-silver-light text-ink border-silver/60",
};

export function Badge({ tone = "neutral", className, ...props }: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone], className)}
      {...props}
    />
  );
}
