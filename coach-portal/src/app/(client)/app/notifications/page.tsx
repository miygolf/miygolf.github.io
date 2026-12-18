import type { Metadata } from "next";
import { NotificationsView } from "@/components/notifications/notifications-view";
import { requireActiveClient } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function ClientNotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireActiveClient();
  return <NotificationsView role="client" userId={me.id} searchParams={await searchParams} />;
}
