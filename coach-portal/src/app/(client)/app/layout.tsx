import { ClientShell } from "@/components/shell/client-shell";
import { requireActiveClient } from "@/lib/auth/session";
import { CLIENT_NAV, readyItems } from "@/lib/nav";
import { signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

// Pending, rejected and suspended clients never get past this check.
export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const me = await requireActiveClient();
  const avatar = me.avatarPath ? await signedUrls(await createClient(), "avatars", [me.avatarPath]) : null;
  const unread = await createClient().then((c) => c.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", me.id).is("read_at", null));
  return <ClientShell items={readyItems(CLIENT_NAV)} name={me.fullName} avatarUrl={avatar?.get(me.avatarPath ?? "")} badges={{ "/app/notifications": unread.count ?? 0 }}>{children}</ClientShell>;
}
