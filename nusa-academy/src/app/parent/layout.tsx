import { AppShell } from "@/components/shell/app-shell";
import { requirePortal } from "@/lib/auth/access";
import { appMetadata } from "@/lib/pwa-apps";

// This portal installs as its own phone app (see src/lib/pwa-apps.ts).
export const metadata = appMetadata("parent");

export default async function ParentLayout({ children }: { children: React.ReactNode }) {
  const access = await requirePortal("parent");
  return (
    <AppShell access={access} portal="parent">
      {children}
    </AppShell>
  );
}
