"use client";
import { useCallback, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { submit } from "@/lib/actions";
import type { OpName } from "@/lib/ops";

/**
 * Sends one write. The one-time key stays the same until the server confirms, so tapping again after a lost
 * connection cannot post twice. Closing and reopening a form starts a new key.
 */
export function useSubmit(op: OpName) {
  const key = useRef<string | null>(null);
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const reset = useCallback((k?: string) => { key.current = k ?? crypto.randomUUID(); setErrors({}); setError(null); }, []);
  const send = (payload: unknown, done?: (data: Record<string, unknown>) => void) => {
    if (pending) return;
    key.current ??= crypto.randomUUID();
    const k = key.current;
    setError(null); setErrors({});
    start(async () => {
      try {
        const r = await submit(op, payload, k);
        if (!r.ok) { setErrors(r.fieldErrors ?? {}); setError(r.error); return; }
        key.current = null;
        toast.success(r.message ?? "Saved");
        done?.(r.data ?? {});
      } catch {
        setError("No answer from the server. It is safe to press the button again: it will not be saved twice.");
      }
    });
  };
  return { send, reset, pending, error, errors };
}
