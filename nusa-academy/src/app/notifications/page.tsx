import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Bell } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { deleteNotificationAction, openNotification } from "@/features/notifications/actions";
import { TYPE_LABEL } from "@/features/notifications/constants";
import { MarkAllRead } from "@/features/notifications/forms";
import { requireAccess } from "@/lib/auth/access";
import { portalsForRoles } from "@/lib/auth/portals";
import { createClient } from "@/lib/supabase/server";
import { cn, formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ show?: string; more?: string }> }) {
  const access = await requireAccess();
  const portals = portalsForRoles(access.roles);
  if (portals.length === 0) redirect("/account/pending");
  const sp = await searchParams;
  const unreadOnly = sp.show === "unread";
  const limit = sp.more === "1" ? 200 : 50;

  const supabase = await createClient();
  let q = supabase
    .from("notifications")
    .select("id, type, title, body, link, read_at, created_at")
    .eq("recipient_id", access.user_id)
    .order("created_at", { ascending: false })
    .limit(limit + 1);
  if (unreadOnly) q = q.is("read_at", null);
  const [{ data }, { count: unread }] = await Promise.all([
    q,
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("recipient_id", access.user_id).is("read_at", null),
  ]);
  const rows = (data ?? []).slice(0, limit);
  const hasMore = (data ?? []).length > limit;

  return (
    <AppShell access={access} portal={portals[0]!.key}>
      <PageHeader
        eyebrow="Account"
        title="Notifications"
        description={unread ? `${unread} unread` : "You are all caught up."}
        actions={(unread ?? 0) > 0 ? <MarkAllRead /> : undefined}
      />
      <div className="mb-4 flex gap-2 text-sm">
        <Link href="/notifications" className={buttonClass(unreadOnly ? "ghost" : "secondary", "sm")} aria-current={!unreadOnly ? "page" : undefined}>
          All
        </Link>
        <Link href="/notifications?show=unread" className={buttonClass(unreadOnly ? "secondary" : "ghost", "sm")} aria-current={unreadOnly ? "page" : undefined}>
          Unread
        </Link>
        <Link href="/account#notifications" className={cn(buttonClass("ghost", "sm"), "ml-auto")}>
          Email &amp; WhatsApp choices
        </Link>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Bell} title={unreadOnly ? "No unread notifications" : "No notifications yet"} description="Booking updates, reminders, payments and coaching feedback will appear here." />
      ) : (
        <Card className="divide-y divide-mist">
          {rows.map((n) => (
            <div key={n.id} data-testid="notification" className={cn("flex items-start gap-3 p-4 sm:p-5", !n.read_at && "bg-info-soft/40")}>
              <span className={cn("mt-2 h-2 w-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-info")} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={n.type === "system" ? "dark" : "neutral"}>{TYPE_LABEL[n.type] ?? n.type}</Badge>
                  <span className="text-xs text-slate">{formatDateTime(n.created_at, { weekday: "short" })}</span>
                  {!n.read_at && <span className="sr-only">Unread</span>}
                </div>
                <p className="mt-1.5 font-medium">{n.title}</p>
                {n.body && <p className="mt-0.5 whitespace-pre-line text-sm text-slate">{n.body}</p>}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
                <form action={openNotification}>
                  <input type="hidden" name="id" value={n.id} />
                  <button className={buttonClass(n.link ? "secondary" : "ghost", "sm")}>{n.link ? "Open" : n.read_at ? "Seen" : "Mark read"}</button>
                </form>
                <ConfirmAction trigger="Remove" triggerVariant="ghost" confirm={false} action={deleteNotificationAction} hidden={{ id: n.id }} />
              </div>
            </div>
          ))}
        </Card>
      )}
      {hasMore && (
        <p className="mt-4 text-center">
          <Link href={`/notifications?more=1${unreadOnly ? "&show=unread" : ""}`} className={buttonClass("ghost", "sm")}>
            Show older
          </Link>
        </p>
      )}
    </AppShell>
  );
}
