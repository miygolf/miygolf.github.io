import { Search, UserX, Users } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { can } from "@/lib/auth/access";
import type { Access } from "@/lib/auth/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/utils";
import { DEMO_MODE } from "@/lib/demo";
import { revokeRoleAction, setStatusAction } from "./actions";
import { GrantRoleForm, InviteUserPanel, ResendInvite } from "./components";
import { ROLE_OPTIONS, canChangeRole, canChangeUser, canSetStatus, visibleRoleOptions } from "./roles";
import { listUsers } from "./queries";

const ROLE_LABEL = Object.fromEntries(ROLE_OPTIONS.map((r) => [r.key, r.label])) as Record<string, string>;
const STATUS_TONE = { active: "success", invited: "info", suspended: "danger", archived: "neutral" } as const;

/** Shared by the Super Admin and Manager portals. */
export async function UsersPage({ access, searchParams }: { access: Access; searchParams: { q?: string; role?: string } }) {
  const { users, error } = await listUsers(searchParams);
  const canManage = can(access, "users.manage");
  const notSetUp = canManage ? await neverSignedIn() : new Set<string>();

  return (
    <>
      <PageHeader
        eyebrow="Users"
        title="Users & roles"
        description="Everyone with an account. Roles decide which portal and data a person can reach."
        actions={canManage ? <InviteUserPanel viewer={access.roles} /> : undefined}
      />
      <form className="mb-4 flex flex-col gap-2 sm:flex-row" role="search">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" aria-hidden="true" />
          <Input name="q" defaultValue={searchParams.q} placeholder="Search name or email" aria-label="Search users" className="pl-9" />
        </div>
        <Select name="role" defaultValue={searchParams.role ?? ""} aria-label="Filter by role" className="sm:w-52">
          <option value="">All roles</option>
          {visibleRoleOptions(access.roles).map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
          <option value="none">No role yet</option>
        </Select>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>

      {error && <Alert tone="danger">Could not load users: {error}</Alert>}

      <Card className="divide-y divide-mist">
        {users.length === 0 && !error && (
          <EmptyState icon={Users} title="No users found" description="Try a different search, or invite someone." />
        )}
        {users.map((u) => {
          const self = u.id === access.user_id;
          const editable = canManage && canChangeUser(access.roles, u.roles, self);
          const statusEditable = canManage && !DEMO_MODE && !self && canSetStatus(access.roles, u.roles);
          return (
            <details key={u.id} className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 hover:bg-paper/60">
                <Avatar name={u.full_name || u.email || "?"} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {u.full_name || "—"} {self && <span className="text-slate">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-slate">{u.email}</p>
                </div>
                <div className="hidden flex-wrap justify-end gap-1.5 sm:flex">
                  {u.roles.length === 0 ? <Badge>No role</Badge> : u.roles.map((r) => <Badge key={r} tone="dark">{ROLE_LABEL[r]}</Badge>)}
                </div>
                <Badge tone={STATUS_TONE[u.status]}>{u.status}</Badge>
              </summary>
              <div className="grid gap-5 bg-paper/50 px-5 pb-5 pt-2 sm:grid-cols-3">
                <div className="text-sm">
                  <p className="text-xs uppercase tracking-wider text-slate">Details</p>
                  <p className="mt-1">{u.phone ?? "No phone"}</p>
                  <p className="text-slate">Joined {formatDate(u.created_at)}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-slate">Roles</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {u.roles.length === 0 && <span className="text-sm text-slate">None — the person cannot open any portal.</span>}
                    {u.roles.map((r) =>
                      editable && !DEMO_MODE && canChangeRole(access.roles, u.roles, r, self) ? (
                        <ConfirmDialog
                          key={r}
                          trigger={`${ROLE_LABEL[r]} ✕`}
                          title={`Remove ${ROLE_LABEL[r]} role?`}
                          description={`${u.full_name || u.email} will lose access to the ${ROLE_LABEL[r]} portal immediately.`}
                          confirmLabel="Remove role"
                          confirmVariant="danger"
                          action={revokeRoleAction}
                          hidden={{ user_id: u.id, role: r }}
                        />
                      ) : (
                        <Badge key={r} tone="dark">
                          {ROLE_LABEL[r]}
                        </Badge>
                      ),
                    )}
                  </div>
                  {editable && <div className="mt-3"><GrantRoleForm userId={u.id} existing={u.roles} viewer={access.roles} target={u.roles} self={self} /></div>}
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-slate">Account</p>
                  <div className="mt-2 space-y-3">
                    {canManage && DEMO_MODE && <p className="text-sm text-slate">Removing roles, suspending and invitation emails are off in the demo, so the demo accounts keep working for everyone.</p>}
                    {canManage && !DEMO_MODE && notSetUp.has(u.id) && (
                      <div>
                        <p className="mb-2 text-sm text-slate">Has never signed in. Invite links expire.</p>
                        <ResendInvite userId={u.id} invite />
                      </div>
                    )}
                    {canManage && !DEMO_MODE && !self && !notSetUp.has(u.id) && u.email && (
                      <div>
                        <p className="mb-2 text-sm text-slate">Can’t sign in or never chose a password? Email a link to set one.</p>
                        <ResendInvite userId={u.id} invite={false} />
                      </div>
                    )}
                    {statusEditable && u.status !== "suspended" && (
                      <ConfirmDialog
                        trigger={<><UserX className="h-4 w-4" /> Suspend</>}
                        title="Suspend this account?"
                        description="The person is signed out of every portal and cannot see any academy data until reactivated."
                        confirmLabel="Suspend"
                        confirmVariant="danger"
                        action={setStatusAction}
                        hidden={{ user_id: u.id, status: "suspended" }}
                      />
                    )}
                    {statusEditable && u.status === "suspended" && (
                      <ConfirmDialog
                        trigger="Reactivate"
                        title="Reactivate this account?"
                        confirmLabel="Reactivate"
                        action={setStatusAction}
                        hidden={{ user_id: u.id, status: "active" }}
                      />
                    )}
                    {!canManage && <p className="text-sm text-slate">View only.</p>}
                    {canManage && !editable && (
                      <p className="text-sm text-slate">
                        {u.roles.includes("owner")
                          ? "The Owner’s account cannot be changed in the app."
                          : "Only a Super Admin can change a Super Admin’s account."}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </details>
          );
        })}
      </Card>
      <p className="mt-3 text-xs text-slate">{users.length} user{users.length === 1 ? "" : "s"}</p>
    </>
  );
}

/** Ids of accounts that have never signed in (their invite may have expired). */
async function neverSignedIn(): Promise<Set<string>> {
  const ids = new Set<string>();
  const admin = createAdminClient();
  if (!admin) return ids;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data) break;
    for (const u of data.users) if (!u.last_sign_in_at) ids.add(u.id);
    if (data.users.length < 1000) break;
  }
  return ids;
}
