"use client";
import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markRead } from "@/lib/notifications/actions";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";

export interface NotificationView { id: string; title: string; body: string | null; when: string; unread: boolean; href: string | null }

export function NotificationRow({ n }: { n: NotificationView }) {
  const read = useAction();
  const content = (
    <>
      <span aria-hidden className={cn("mt-2 size-2 shrink-0 rounded-full", n.unread ? "bg-primary" : "bg-transparent")} />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm", n.unread ? "font-semibold" : "font-medium")}>{n.title}{n.unread && <span className="sr-only"> (unread)</span>}</span>
        {n.body && <span className="block text-sm text-muted-foreground">{n.body}</span>}
        <span className="block text-xs text-muted-foreground">{n.when}</span>
      </span>
    </>
  );
  return (
    <li className={cn("flex items-start gap-2 pr-2", n.unread && "bg-secondary/40")}>
      {n.href ? (
        <Link href={n.href} onClick={() => { if (n.unread) void markRead({ id: n.id }); }} className="flex min-h-14 min-w-0 flex-1 items-start gap-3 px-4 py-3 hover:bg-muted/60 sm:px-5">{content}</Link>
      ) : (
        <div className="flex min-h-14 min-w-0 flex-1 items-start gap-3 px-4 py-3 sm:px-5">{content}</div>
      )}
      {n.unread && (
        <Button type="button" size="sm" variant="ghost" className="mt-1.5" aria-label={`Mark "${n.title}" as read`} loading={read.pending} disabled={!read.ready} onClick={() => read.run(() => markRead({ id: n.id }))}><Check aria-hidden /></Button>
      )}
    </li>
  );
}
