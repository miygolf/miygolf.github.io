import { AppShell } from "@/components/shell/app-shell";
import { requirePortal } from "@/lib/auth/access";
import { appMetadata } from "@/lib/pwa-apps";

// This portal installs as its own phone app (see src/lib/pwa-apps.ts).
export const metadata = appMetadata("student");

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const access = await requirePortal("student");
  return (
    <AppShell access={access} portal="student">
      {children}
    </AppShell>
  );
}
