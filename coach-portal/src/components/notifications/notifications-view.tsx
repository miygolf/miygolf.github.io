import Link from "next/link";
import { MarkAllButton } from "@/components/notifications/mark-all-button";
import { NotificationRow } from "@/components/notifications/notification-row";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pager } from "@/components/ui/pagination";
import { formatDateTime } from "@/lib/datetime";
import { notificationHref } from "@/lib/notifications/links";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

const PAGE = 25;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Shared by the coach and client notification pages. RLS already limits rows to the caller's own. */
export async function NotificationsView({ role, userId, searchParams }: { role: "coach" | "client"; userId: string; searchParams: Record<string, string | string[] | undefined> }) {
  const base = role === "coach" ? "/coach/notifications" : "/app/notifications";
  const unreadOnly = first(searchParams.filter) === "unread";
  const pn = Number.parseInt(first(searchParams.page) ?? "1", 10);
  const page = Number.isFinite(pn) && pn >= 1 && pn <= 1000 ? pn : 1;
  const supabase = await createClient();
  let q = supabase.from("notifications").select("id, type, title, body, entity_type, entity_id, read_at, created_at", { count: "exact" }).eq("user_id", userId).order("created_at", { ascending: false });
  if (unreadOnly) q = q.is("read_at", null);
  const [list, unread] = await Promise.all([
    q.range((page - 1) * PAGE, page * PAGE - 1),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null),
  ]);
  const rows = (list.data ?? []) as { id: string; title: string; body: string | null; entity_type: string | null; entity_id: string | null; read_at: string | null; created_at: string }[];
  const unreadCount = unread.count ?? 0;
  const filters = [{ key: "all", label: "All", href: base }, { key: "unread", label: `Unread${unreadCount ? ` (${unreadCount})` : ""}`, href: `${base}?filter=unread` }];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Notifications</h1>
          <p className="mt-1 text-muted-foreground">Updates about your lessons, bookings, drills and payments.</p>
        </div>
        {unreadCount > 0 && <MarkAllButton />}
      </div>
      <nav aria-label="Notification filters" className="flex gap-1">
        {filters.map((f) => (
          <Link key={f.key} href={f.href} aria-current={(f.key === "unread") === unreadOnly ? "page" : undefined}
            className={cn("inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium", (f.key === "unread") === unreadOnly ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}>{f.label}</Link>
        ))}
      </nav>
      {list.error ? <Alert variant="error">We could not load your notifications. Refresh the page to try again.</Alert> : rows.length === 0 ? (
        <EmptyState title={unreadOnly ? "You are all caught up" : "No notifications yet"}>{unreadOnly ? undefined : "Booking, lesson and practice updates will show up here."}</EmptyState>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y">
            {rows.map((n) => (
              <NotificationRow key={n.id} n={{ id: n.id, title: n.title, body: n.body, when: formatDateTime(n.created_at), unread: n.read_at === null, href: notificationHref(role, n.entity_type, n.entity_id) }} />
            ))}
          </ul>
        </Card>
      )}
      <Pager page={page} pageSize={PAGE} total={list.count ?? 0} hrefFor={(n) => `${base}?${unreadOnly ? "filter=unread&" : ""}page=${n}`} />
    </div>
  );
}
