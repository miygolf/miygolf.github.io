"use client";
import { useActionState } from "react";
import type { ActionState } from "@/lib/errors";

type Initial = Record<string, string | number | boolean | null | undefined>;

/**
 * useActionState plus helpers that keep what people typed after a refused
 * save (React resets forms after every action; the action echoes values back).
 */
export function useFormAction(action: (prev: ActionState, fd: FormData) => Promise<ActionState>, initial: Initial = {}) {
  const [state, run, pending] = useActionState(action, null);
  const echoed = state && !state.ok ? state.values : undefined;
  const val = (key: string): string => {
    if (echoed) return echoed[key] ?? "";
    const v = initial[key];
    return v === null || v === undefined || typeof v === "boolean" ? "" : String(v);
  };
  const on = (key: string): boolean => (echoed ? echoed[key] === "on" : Boolean(initial[key]));
  const err = (key: string): string | undefined => state?.fieldErrors?.[key];
  return { state, run, pending, val, on, err };
}
