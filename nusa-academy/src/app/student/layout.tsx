import { AppShell } from "@/components/shell/app-shell";
import { requirePortal } from "@/lib/auth/access";

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const access = await requirePortal("student");
  return (
    <AppShell access={access} portal="student">
      {children}
    </AppShell>
  );
}
