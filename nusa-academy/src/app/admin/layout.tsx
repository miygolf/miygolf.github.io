import { AppShell } from "@/components/shell/app-shell";
import { requirePortal } from "@/lib/auth/access";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const access = await requirePortal("admin");
  return (
    <AppShell access={access} portal="admin">
      {children}
    </AppShell>
  );
}
