import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "./card";

export function StatCard({ label, value, hint, icon: Icon }: { label: string; value: string | number; hint?: string; icon?: LucideIcon }) {
  return (
    <Card className="min-w-0 p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-slate">{label}</p>
        {Icon && <Icon className="h-4 w-4 text-silver" aria-hidden="true" />}
      </div>
      {/* Long values (money) are a size smaller on a phone, so two cards still fit side by side. */}
      <p className={cn("mt-3 font-semibold tracking-tight tabular-nums break-words", String(value).length > 7 ? "text-xl sm:text-3xl" : "text-3xl")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate">{hint}</p>}
    </Card>
  );
}
