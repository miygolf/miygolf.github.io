import type { Metadata } from "next";
import { NotificationsView } from "@/components/notifications/notifications-view";
import { requireCoach } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function CoachNotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireCoach();
  return <NotificationsView role="coach" userId={me.id} searchParams={await searchParams} />;
}
