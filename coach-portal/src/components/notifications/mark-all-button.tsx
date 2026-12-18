"use client";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markAllRead } from "@/lib/notifications/actions";
import { useAction } from "@/lib/use-action";

export function MarkAllButton() {
  const { ready, pending, run } = useAction();
  return <Button type="button" variant="outline" size="sm" loading={pending} disabled={!ready} onClick={() => run(() => markAllRead())}><CheckCheck aria-hidden /> Mark all as read</Button>;
}
