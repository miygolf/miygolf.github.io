"use client";
import { HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export const TOUR_EVENT = "nusa:tour";

/** "?" in the header: replays the guided tour of this portal's home page. */
export function TourHelpButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      data-tour="help"
      data-testid="tour-help"
      aria-label="Show the guide"
      title="Show the guide"
      onClick={() => window.dispatchEvent(new Event(TOUR_EVENT))}
      className={cn("grid h-9 w-9 place-items-center rounded-lg text-silver hover:bg-steel hover:text-white", className)}
    >
      <HelpCircle className="h-[1.1rem] w-[1.1rem]" aria-hidden="true" />
    </button>
  );
}
