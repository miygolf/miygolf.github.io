import { ArrowLeftRight, BarChart3, BookOpen, Building2, CalendarCheck, Compass, HandCoins, FileText, GraduationCap, LayoutDashboard, Landmark, Package, ReceiptText, Scale, Settings, ShoppingBag, ShoppingCart, Truck, Users, UsersRound, type LucideIcon } from "lucide-react";
import type { Access } from "./auth/access";

export interface NavItem { href: string; label: string; icon: LucideIcon; any: string[]; group: string }
/** The modules. "any": at least one of these permissions shows the module. */
export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, any: ["dashboard.view"], group: "" },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight, any: ["transactions.create", "accounting.view", "payments.record", "coaching.payments"], group: "" },
  { href: "/coaching", label: "Coaching", icon: GraduationCap, any: ["coaching.view"], group: "Operations" },
  { href: "/inventory", label: "Inventory", icon: Package, any: ["inventory.view"], group: "Operations" },
  { href: "/sales", label: "Sales", icon: ShoppingBag, any: ["sales.view"], group: "Operations" },
  { href: "/invoices", label: "Invoices", icon: FileText, any: ["sales.view", "coaching.view"], group: "Operations" },
  { href: "/owed", label: "Money owed", icon: HandCoins, any: ["payments.record"], group: "Operations" },
  { href: "/purchases", label: "Purchases", icon: ShoppingCart, any: ["purchases.view"], group: "Operations" },
  { href: "/expenses", label: "Expenses", icon: ReceiptText, any: ["expenses.view", "expenses.create"], group: "Operations" },
  { href: "/customers", label: "Customers", icon: UsersRound, any: ["customers.view"], group: "Contacts" },
  { href: "/suppliers", label: "Suppliers", icon: Truck, any: ["suppliers.view"], group: "Contacts" },
  { href: "/accounting", label: "Accounting", icon: BookOpen, any: ["accounting.view"], group: "Finance" },
  { href: "/banking", label: "Banking", icon: Landmark, any: ["banking.view"], group: "Finance" },
  { href: "/plan", label: "Plan ahead", icon: Compass, any: ["finance.view"], group: "Finance" },
  { href: "/month-end", label: "Month end", icon: CalendarCheck, any: ["accounting.view"], group: "Finance" },
  { href: "/reports", label: "Reports", icon: BarChart3, any: ["reports.view"], group: "Finance" },
  { href: "/tax", label: "Tax & Compliance", icon: Scale, any: ["tax.view"], group: "Finance" },
  { href: "/team", label: "User Management", icon: Users, any: ["users.manage", "audit.view"], group: "Set-up" },
  { href: "/settings", label: "Business Settings", icon: Settings, any: ["settings.manage"], group: "Set-up" },
];
export const APP_ICON = Building2;
export const navFor = (a: Pick<Access, "permissions">) => NAV.filter((n) => n.any.some((p) => a.permissions.includes(p)));
/** The four fixed places on a phone, then More. Someone without one of them gets their next module instead. */
export function bottomNav(a: Pick<Access, "permissions">): NavItem[] {
  const mine = navFor(a), want = ["/dashboard", "/transactions", "/coaching", "/inventory"];
  const first = want.map((h) => mine.find((n) => n.href === h)).filter((n): n is NavItem => !!n);
  return [...first, ...mine.filter((n) => !first.includes(n))].slice(0, 4);
}
