import * as React from "react";
import { cn } from "@/lib/utils";

/** Native select: best keyboard and screen-reader support, and the OS picker on phones. */
export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "flex h-11 w-full rounded-lg border border-input bg-card px-3 text-base text-foreground shadow-xs focus-visible:border-ring disabled:opacity-50 sm:text-sm",
        className,
      )}
      {...props}
    />
  );
}
