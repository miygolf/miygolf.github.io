"use client";
import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A plain GET form that answers as soon as a choice changes. Without scripts its button still works. */
export function AutoForm({ action, className, children }: { action: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form
      action={action}
      aria-busy={pending}
      className={cn(className, pending && "opacity-60")}
      onChange={(e) => {
        const q = new URLSearchParams();
        for (const [k, v] of new FormData(e.currentTarget)) if (typeof v === "string" && v) q.set(k, v);
        start(() => router.push(`${action}?${q}`, { scroll: false }));
      }}
    >
      {children}
    </form>
  );
}
