import { AppShell } from "@/components/shell/app-shell";
import { requirePortal } from "@/lib/auth/access";

export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  const access = await requirePortal("coach");
  return (
    <AppShell access={access} portal="coach">
      {children}
    </AppShell>
  );
}
