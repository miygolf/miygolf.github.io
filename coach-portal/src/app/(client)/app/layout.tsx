import { ClientShell } from "@/components/shell/client-shell";
import { requireActiveClient } from "@/lib/auth/session";
import { CLIENT_NAV, readyItems } from "@/lib/nav";

// Pending, rejected and suspended clients never get past this check.
export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const me = await requireActiveClient();
  return <ClientShell items={readyItems(CLIENT_NAV)} name={me.fullName}>{children}</ClientShell>;
}
