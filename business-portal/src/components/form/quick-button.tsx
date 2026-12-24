"use client";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { OpName } from "@/lib/ops";
import { useHydrated } from "@/lib/use-hydrated";
import { useSubmit } from "@/lib/use-submit";
import { toast } from "sonner";
import { useEffect } from "react";
/** One tap, one checked action. Only for things that can be undone. */
export function QuickButton({ op, data, children, ...b }: { op: OpName; data: Record<string, unknown>; children: React.ReactNode } & Pick<ButtonProps, "variant" | "size" | "className">) {
  const { send, pending, error } = useSubmit(op), ready = useHydrated();
  useEffect(() => { if (error) toast.error(error); }, [error]);
  return <Button type="button" {...b} loading={pending} disabled={!ready} onClick={() => send(data)}>{children}</Button>;
}
