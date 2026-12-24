import type { Metadata } from "next";
import { DataTable, PageHead, Pager, Section, Tabs } from "@/components/data/table";
import { Filters } from "@/components/data/filters";
import { InviteForm, RevokeButton } from "@/components/form/team";
import { Status, words } from "@/components/ui/status";
import { ROLE_NAMES, can, type Role } from "@/lib/auth/access";
import { requireAccess } from "@/lib/auth/session";
import { SIZE, db, pageOf, paged, range, rows, type Search } from "@/lib/data";
import { dateTime, day, period } from "@/lib/dates";
export const metadata: Metadata = { title: "User Management" };
export default async function Team({ searchParams }: { searchParams: Search }) {
  const a = await requireAccess("users.manage", "audit.view"), sp = await searchParams, page = pageOf(sp.page), d = await db(), users = can(a, "users.manage"), tab = sp.tab === "log" && can(a, "audit.view") ? "log" : users ? "" : "log";
  const people = await rows(d.from("business_members").select("id, user_id, role, status, joined_at, profiles(full_name, email, phone), member_permissions(granted)").order("joined_at"));
  let body;
  if (tab === "log") {
    let s = d.from("audit_logs").select("id, user_id, action, entity_type, entity_id, old_values, new_values, created_at", { count: "exact" }).order("created_at", { ascending: false }).range(...range(page));
    if (sp.who) s = s.eq("user_id", sp.who); if (sp.type) s = s.eq("entity_type", sp.type);
    if (sp.p) { const r = period(sp.p, sp.from, sp.to); s = s.gte("created_at", `${r.from}T00:00:00+08:00`).lte("created_at", `${r.to}T23:59:59+08:00`); }
    const { rows: list, total } = await paged(s), name = (x: string | null) => people.find((p) => p.user_id === x)?.profiles?.full_name ?? (x ? "Former user" : "System");
    const changed = (o: Record<string, unknown> | null, n: Record<string, unknown> | null) => (n ? Object.keys(n) : []).filter((k) => k !== "updated_at" && JSON.stringify(o?.[k]) !== JSON.stringify(n![k])).slice(0, 6);
    body = <><Filters period={sp.p ?? "all"} from={sp.from} to={sp.to} selects={[{ name: "who", label: "Person", all: "Everyone", options: people.map((p) => [p.user_id, p.profiles?.full_name ?? ""]) }, { name: "type", label: "What", all: "Everything", options: ["session", "invoices", "payments", "expenses", "journal_entries", "sales", "purchases", "products", "inventory_items", "customers", "suppliers", "coaching_sessions", "business_members", "member_permissions", "business_settings"].map((t) => [t, words(t)]) }]} />
      <DataTable label="Activity log" rows={list} id={(r) => r.id} empty="Nothing found." cols={[{ label: "What", cell: (r) => String(r.action).startsWith("export:") ? `Exported ${String(r.action).split(":")[1]!.replace(/-/g, " ")}` : `${words(r.action)}${r.entity_type === "session" ? "" : `: ${words(r.entity_type).toLowerCase()}`}`, on: "title" }, { label: "Who", cell: (r) => name(r.user_id), on: "sub" }, { label: "When", cell: (r) => dateTime(r.created_at) }, { label: "Changed", cell: (r) => (r.old_values && r.new_values ? changed(r.old_values, r.new_values).map((k) => `${words(k)}: ${short(r.old_values[k])} to ${short(r.new_values[k])}`).join("; ") : "") }]} /><Pager page={page} size={SIZE} total={total} params={sp} base="/team" /></>;
  } else {
    const inv = await rows(d.from("user_invitations").select("id, email, full_name, role, expires_at").eq("status", "pending").order("created_at", { ascending: false }));
    body = <><DataTable label="Team" rows={people} id={(r) => r.id} href={(r) => `/team/${r.id}`} cols={[{ label: "Name", cell: (r) => r.profiles?.full_name || r.profiles?.email, on: "title" }, { label: "Email", cell: (r) => r.profiles?.email, on: "sub" }, { label: "Role", cell: (r) => ROLE_NAMES[r.role as Role] }, { label: "Access", cell: (r) => (r.member_permissions.length ? `${r.member_permissions.length} personal ${r.member_permissions.length === 1 ? "change" : "changes"}` : "") }, { label: "Status", cell: (r) => <Status value={r.status} />, on: "value" }]} />
      {inv.length > 0 && <Section title="Invited, not joined yet"><DataTable label="Invitations" rows={inv} id={(r) => r.id} cols={[{ label: "Name", cell: (r) => r.full_name || r.email, on: "title" }, { label: "Email", cell: (r) => r.email, on: "sub" }, { label: "Role", cell: (r) => ROLE_NAMES[r.role as Role] }, { label: "Valid until", cell: (r) => `Until ${day(r.expires_at)}` }, { label: "Cancel", cell: (r) => <RevokeButton id={r.id} />, on: "value" }]} /></Section>}</>;
  }
  return <><PageHead title="User Management">{users && tab === "" && <InviteForm owner={a.role === "owner"} />}</PageHead><Tabs base="/team" current={tab} tabs={[...(users ? [["", "People"] as [string, string]] : []), ...(can(a, "audit.view") ? [["log", "Activity log"] as [string, string]] : [])]} />{body}</>;
}
const short = (v: unknown) => { const s = v === null || v === undefined || v === "" ? "empty" : typeof v === "object" ? "details" : String(v); return s.length > 30 ? `${s.slice(0, 30)}...` : s; };
