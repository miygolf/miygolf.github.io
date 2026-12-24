import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, CloudOff, LogOut, UserRound } from "lucide-react";
import { logout } from "@/lib/auth/actions";
import { ROLE_NAMES } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { navFor } from "@/lib/nav";
export const metadata: Metadata = { title: "More" };
export default async function More() {
  const a = await requireAccess();
  const items = [...navFor(a).map((n) => ({ ...n })), { href: "/drafts", label: "Drafts on this phone", icon: CloudOff, group: "You" }, { href: "/profile", label: "Your profile", icon: UserRound, group: "You" }];
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{a.name}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{a.fullName}, {ROLE_NAMES[a.role]}</p>
      {groups.map((g) => (
        <section key={g} className="mt-5">{g && <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{g}</h2>}
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">{items.filter((i) => i.group === g).map((i) => <li key={i.href}><Link href={i.href} className="flex min-h-13 items-center gap-3 px-4 text-sm font-medium hover:bg-muted"><i.icon className="size-5 text-primary" aria-hidden /><span className="flex-1">{i.label}</span><ChevronRight className="size-4 text-muted-foreground" aria-hidden /></Link></li>)}</ul>
        </section>
      ))}
      <form action={logout} className="mt-5"><button className="flex min-h-13 w-full items-center gap-3 rounded-xl border bg-card px-4 text-sm font-medium text-destructive"><LogOut className="size-5" aria-hidden />Sign out</button></form>
    </>
  );
}
