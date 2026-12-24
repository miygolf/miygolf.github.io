"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { invite, revokeInvitation, updateProfile } from "@/lib/actions";
import { ROLE_NAMES, type Role } from "@/lib/auth/access";
import { useHydrated } from "@/lib/use-hydrated";
import { useSubmit } from "@/lib/use-submit";

const ROLES: Record<Role, string> = { owner: "Everything, including users and settings", manager: "Daily work and reports, not the critical accounting settings", coach: "Their own students, lessons and coaching payments", sales: "Sales, stock and customers, no financial statements", accountant: "Accounts, bank and reports, no user management" };
export function InviteForm({ owner }: { owner: boolean }) {
  const router = useRouter(), ready = useHydrated(), [open, setOpen] = useState(false), [pending, start] = useTransition();
  const [v, setV] = useState({ email: "", full_name: "", role: "coach" as Role }), [error, setError] = useState(""), [done, setDone] = useState<{ message: string; link: string | null } | null>(null);
  const text = done?.link ? `You are invited to our business portal. Open this link once to choose your password: ${done.link}` : "";
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setV({ email: "", full_name: "", role: "coach" }); setError(""); setDone(null); } else router.refresh(); }}>
      <DialogTrigger asChild><Button disabled={!ready}>Invite someone</Button></DialogTrigger>
      <DialogContent title="Invite someone">
        {done ? <div className="space-y-3 pb-2"><Alert variant="success">{done.message}</Alert>{done.link && <><p className="text-sm">Send this link only to {v.full_name || v.email}. It works once and lets them choose a password.</p><p className="rounded-lg border bg-muted p-3 text-xs [overflow-wrap:anywhere]" data-invite-link>{done.link}</p><div className="flex gap-2"><Button type="button" variant="outline" onClick={() => navigator.clipboard.writeText(done.link!).then(() => toast.success("Copied"), () => toast.error("Select the link and copy it"))}><Copy aria-hidden /> Copy</Button><Button asChild><a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden /> WhatsApp</a></Button></div></>}</div>
          : <form noValidate className="space-y-4 pb-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await invite(v).catch(() => null); if (!r) setError("No connection. Try again."); else if (r.ok) setDone({ message: r.message ?? "Invitation ready", link: r.data?.link ?? null }); else setError(r.error); }); }}>
            {error && <Alert variant="error">{error}</Alert>}
            <Field id="in" label="Name"><Input id="in" value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} /></Field><Field id="ie" label="Email"><Input id="ie" type="email" autoCapitalize="none" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
            <div className="space-y-1.5"><Label htmlFor="ir">Role</Label><Select id="ir" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value as Role })}>{(Object.keys(ROLES) as Role[]).filter((r) => owner || r !== "owner").map((r) => <option key={r} value={r}>{ROLE_NAMES[r]}</option>)}</Select><p className="text-xs text-muted-foreground">{ROLES[v.role]}.</p></div>
            <Button type="submit" className="w-full" loading={pending}>Create invitation</Button></form>}
      </DialogContent>
    </Dialog>
  );
}
export function RevokeButton({ id }: { id: string }) {
  const [pending, start] = useTransition(), ready = useHydrated();
  return <Button type="button" variant="outline" size="sm" loading={pending} disabled={!ready} onClick={() => start(async () => { const r = await revokeInvitation(id); if (r.ok) toast.success(r.message); else toast.error(r.error); })}>Cancel</Button>;
}

export interface Perm { code: string; module: string; description: string; byRole: Record<string, boolean>; own: boolean | null }
/** Role, on/off and personal exceptions. "own" = null means: as the role says. */
export function MemberForm({ id, role, status, perms, owner, self, mine }: { id: string; role: Role; status: string; perms: Perm[]; owner: boolean; self: boolean; mine: string[] }) {
  const ready = useHydrated(), { send, pending, error } = useSubmit("update_member");
  const [r, setR] = useState<Role>(role), [on, setOn] = useState(status === "active"), [p, setP] = useState<Record<string, boolean | null>>(Object.fromEntries(perms.map((x) => [x.code, x.own])));
  const changes = Object.fromEntries(perms.filter((x) => p[x.code] !== x.own).map((x) => [x.code, p[x.code] ?? null])), modules = [...new Set(perms.map((x) => x.module))];
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); send({ member_id: id, role: r, status: on ? "active" : "inactive", permissions: changes }); }}>
      {error && <Alert variant="error">{error}</Alert>}
      <div className="space-y-4 rounded-xl border bg-card p-4"><div className="space-y-1.5"><Label htmlFor="mr">Role</Label><Select id="mr" value={r} disabled={self && !owner} onChange={(e) => setR(e.target.value as Role)}>{(Object.keys(ROLES) as Role[]).filter((x) => owner || x !== "owner" || role === "owner").map((x) => <option key={x} value={x}>{ROLE_NAMES[x]}</option>)}</Select><p className="text-xs text-muted-foreground">{ROLES[r]}.</p></div>
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" className="size-5 accent-[var(--primary)]" checked={on} disabled={self} onChange={(e) => setOn(e.target.checked)} /> Can sign in and work</label></div>
      {r === "owner" ? <p className="text-sm text-muted-foreground">An owner always has full access.</p> : <div className="space-y-4"><div><h2 className="text-base font-semibold">Permissions</h2><p className="text-sm text-muted-foreground">The role decides. Change a line only for an exception for this person.</p></div>
        {modules.map((m) => <fieldset key={m} className="overflow-hidden rounded-xl border bg-card"><legend className="sr-only">{m}</legend><p aria-hidden className="border-b bg-muted/60 px-4 py-2 text-xs font-semibold text-muted-foreground">{m}</p><ul className="divide-y">{perms.filter((x) => x.module === m).map((x) => { const v = p[x.code] ?? null; return <li key={x.code} className="flex items-center gap-3 px-4 py-2 text-sm"><label htmlFor={x.code} className="min-w-0 flex-1">{x.description}</label><Select id={x.code} className="w-36 shrink-0" disabled={!owner && !mine.includes(x.code)} value={v === null ? "" : String(v)} onChange={(e) => setP({ ...p, [x.code]: e.target.value === "" ? null : e.target.value === "true" })}><option value="">Role: {x.byRole[r] ? "yes" : "no"}</option><option value="true">Always yes</option><option value="false">Always no</option></Select></li>; })}</ul></fieldset>)}</div>}
      <div className="sticky bottom-20 z-20 rounded-xl border bg-card p-3 shadow-sm lg:bottom-4"><Button type="submit" className="w-full" loading={pending} disabled={!ready}>Save access</Button></div>
    </form>
  );
}
export function ProfileForm({ name, phone }: { name: string; phone: string }) {
  const ready = useHydrated(), [pending, start] = useTransition(), [v, setV] = useState({ full_name: name, phone });
  return <form noValidate className="space-y-4 rounded-xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await updateProfile(v); if (r.ok) toast.success(r.message); else toast.error(r.error); }); }}><Field id="fn" label="Name"><Input id="fn" autoComplete="name" value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} /></Field><Field id="ph" label="Phone"><Input id="ph" type="tel" autoComplete="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field><Button type="submit" loading={pending} disabled={!ready}>Save</Button></form>;
}
