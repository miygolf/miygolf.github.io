import { AppShell } from "@/components/shell/app-shell";
import { requirePortal } from "@/lib/auth/access";

export default async function ParentLayout({ children }: { children: React.ReactNode }) {
  const access = await requirePortal("parent");
  return (
    <AppShell access={access} portal="parent">
      {children}
    </AppShell>
  );
}
