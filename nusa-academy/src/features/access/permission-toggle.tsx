"use client";
import { useOptimistic, useState, useTransition } from "react";
import { cn } from "@/lib/utils";
import { setRolePermission } from "./actions";

/** Switch that grants/revokes one permission for one role (optimistic, rolls back on error). */
export function PermissionToggle({ role, permission, granted, label }: { role: string; permission: string; granted: boolean; label: string }) {
  const [optimistic, setOptimistic] = useOptimistic(granted);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        role="switch"
        aria-checked={optimistic}
        aria-label={label}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            setOptimistic(!optimistic);
            const res = await setRolePermission(role, permission, !optimistic);
            if (!res.ok) setError(res.error ?? "Failed");
          })
        }
        className={cn(
          "relative h-6 w-11 rounded-full border transition-colors disabled:opacity-60",
          optimistic ? "border-ink bg-ink" : "border-mist bg-mist",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-[1.125rem] w-[1.125rem] rounded-full bg-white shadow transition-transform",
            optimistic ? "translate-x-[1.3rem]" : "translate-x-0.5",
          )}
        />
      </button>
      {error && <span className="mt-1 text-[0.7rem] text-danger">{error}</span>}
    </div>
  );
}
