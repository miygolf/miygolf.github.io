import { AppShell } from "@/components/shell/app-shell";
import { requirePortal } from "@/lib/auth/access";

export default async function ManagerLayout({ children }: { children: React.ReactNode }) {
  const access = await requirePortal("manager");
  return (
    <AppShell access={access} portal="manager">
      {children}
    </AppShell>
  );
}
