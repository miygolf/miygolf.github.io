import type { Metadata } from "next";
import { VideoAppsPage } from "@/features/video-app/page";
import { requirePortal } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Video apps" };

export default async function Page() {
  const access = await requirePortal("student");
  return <VideoAppsPage access={access} portal="student" />;
}
