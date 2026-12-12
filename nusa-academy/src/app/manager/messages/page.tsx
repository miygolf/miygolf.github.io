import type { Metadata } from "next";
import { MessagesPage } from "@/features/notifications/pages";
import { requireStaffPage } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Messages" };

export default async function Page() {
  const access = await requireStaffPage("/manager", "notifications.send");
  return <MessagesPage access={access} base="/manager" />;
}
