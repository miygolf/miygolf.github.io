import { PageHead } from "@/components/data/table";
import { MemberForm, type Perm } from "@/components/form/team";
import type { Role } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { db, one, rows } from "@/lib/data";
export default async function Member({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireAccess("users.manage"), { id } = await params, d = await db();
  const m = await one(d.from("business_members").select("id, user_id, role, status, updated_at, profiles(full_name, email, phone), member_permissions(permission_id, granted)").eq("id", id).single());
  const [p, rp] = await Promise.all([rows(d.from("permissions").select("id, code, module, description").order("sort")), rows(d.from("role_permissions").select("role, permission_id"))]);
  const perms: Perm[] = p.map((x) => ({ code: x.code, module: x.module, description: x.description, own: m.member_permissions.find((y: { permission_id: string }) => y.permission_id === x.id)?.granted ?? null, byRole: Object.fromEntries(["manager", "coach", "sales", "accountant"].map((r) => [r, rp.some((y) => y.role === r && y.permission_id === x.id)])) }));
  return <><PageHead title={m.profiles?.full_name || m.profiles?.email} sub={[m.profiles?.email, m.profiles?.phone].filter(Boolean).join(" · ")} back={{ href: "/team", label: "People" }} /><MemberForm key={m.updated_at} id={id} role={m.role as Role} status={m.status} perms={perms} owner={a.role === "owner"} self={m.user_id === a.userId} mine={a.permissions} /></>;
}
