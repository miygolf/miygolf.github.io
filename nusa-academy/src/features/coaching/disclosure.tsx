"use client";
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A section that opens on tap. `open` only sets how it starts, so a refresh
 * after saving does not snap it shut while someone is using it.
 */
export function Disclosure({ summary, children, open, className }: { summary: ReactNode; children: ReactNode; open?: boolean; className?: string }) {
  const [isOpen, setOpen] = useState(Boolean(open));
  return (
    <details open={isOpen} onToggle={(e) => setOpen(e.currentTarget.open)} className={cn("group rounded-xl border border-mist bg-white", className)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{summary}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate transition group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="border-t border-mist p-4">{children}</div>
    </details>
  );
}
