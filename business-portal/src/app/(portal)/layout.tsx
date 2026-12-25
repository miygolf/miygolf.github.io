import { Shell, type Quick } from "@/components/shell/shell";
import { can } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { CoachAuto } from "@/components/coach/auto";
import { getLink } from "@/lib/coach/sync";
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const a = await requireAccess();
  const all: [string, Quick][] = [
    ["sales.create", { href: "/sales/new", label: "New sale" }], ["coaching.record", { href: "/coaching?new=lesson", label: "Lesson" }], ["payments.record", { href: "/transactions?new=payment", label: "Payment received" }],
    ["expenses.create", { href: "/expenses?new=expense", label: "Expense" }], ["purchases.create", { href: "/purchases/new", label: "Purchase" }], ["transactions.create", { href: "/transactions?new=transaction", label: "Owner money, transfer or other income" }],
  ];
  const linked = a.role === "owner" && !!(await getLink(a.businessId).catch(() => null))?.link?.session;
  return <Shell access={{ permissions: a.permissions, name: a.name, fullName: a.fullName, role: a.role, businessId: a.businessId, userId: a.userId }} quick={all.filter(([p]) => can(a, p)).map(([, q]) => q)}>{linked && <CoachAuto />}{children}</Shell>;
}
