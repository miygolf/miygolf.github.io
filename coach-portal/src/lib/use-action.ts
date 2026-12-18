"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/schemas";
import { useHydrated } from "@/lib/use-hydrated";

/** Runs a server action, toasts the outcome and keeps field errors for the form to show. */
export function useAction() {
  const [pending, start] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const ready = useHydrated(); // forms stay disabled until JS is ready, so a native submit can never leak fields into the URL
  const [error, setError] = useState<string | null>(null);

  function run<T>(fn: () => Promise<ActionResult<T>>, onOk?: (r: Extract<ActionResult<T>, { ok: true }>) => void) {
    setError(null);
    setFieldErrors({});
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        onOk?.(r);
      } else {
        setError(r.error);
        setFieldErrors(r.fieldErrors ?? {});
        if (!r.fieldErrors) toast.error(r.error);
      }
    });
  }
  return { ready, pending, error, fieldErrors, run };
}
