import { Fragment } from "react";
import { Lock } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { PermissionToggle } from "./permission-toggle";

const EDITABLE_ROLES = ["manager", "coach", "student", "parent"] as const;

export async function AccessPage({ owner = false }: { owner?: boolean }) {
  const supabase = await createClient();
  const [{ data: roles }, { data: permissions }, { data: grants }] = await Promise.all([
    supabase.from("roles").select("id, key, name").order("sort_order"),
    supabase.from("permissions").select("key, module, name, description").order("sort_order"),
    supabase.from("role_permissions").select("role_id, permission_key"),
  ]);
  const roleIdByKey = new Map((roles ?? []).map((r) => [r.key as string, r.id as string]));
  const granted = new Set((grants ?? []).map((g) => `${g.role_id}:${g.permission_key}`));
  const modules = [...new Set((permissions ?? []).map((p) => p.module as string))];

  return (
    <>
      <PageHeader
        eyebrow="Security"
        title="Role permissions"
        description="Decide what each role may do. Changes apply instantly — the database enforces them on every request."
      />
      <Alert tone="info" className="mb-6">
        Students, parents and coaches always see only their own records (and their students&apos; records). Permissions here add
        academy-wide powers on top. Granting finance or audit permissions to coaches is not recommended.
      </Alert>
      <Card>
        <Table>
          <THead>
            <tr>
              <TH>Permission</TH>
              <TH className="text-center">
                <span className="inline-flex items-center gap-1">
                  <Lock className="h-3 w-3" /> {owner ? "Super Admin & Owner" : "Super Admin"}
                </span>
              </TH>
              {EDITABLE_ROLES.map((r) => (
                <TH key={r} className="text-center">
                  {roles?.find((x) => x.key === r)?.name ?? r}
                </TH>
              ))}
            </tr>
          </THead>
          <tbody>
            {modules.map((m) => (
              <Fragment key={m}>{moduleRows(m)}</Fragment>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );

  function moduleRows(module: string) {
    const perms = (permissions ?? []).filter((p) => p.module === module);
    return (
      <>
        <tr className="bg-paper">
          <td colSpan={2 + EDITABLE_ROLES.length} className="px-5 pt-5 pb-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate">
            {module}
          </td>
        </tr>
        {perms.map((p) => (
          <TR key={p.key}>
            <TD className="min-w-64">
              <p className="font-medium">{p.name}</p>
              <p className="text-xs text-slate">{p.description}</p>
            </TD>
            <TD className="text-center text-xs text-slate">Always</TD>
            {EDITABLE_ROLES.map((r) => {
              const roleId = roleIdByKey.get(r)!;
              return (
                <TD key={r} className="text-center">
                  <PermissionToggle
                    role={r}
                    permission={p.key}
                    granted={granted.has(`${roleId}:${p.key}`)}
                    label={`${p.name} for ${r}`}
                  />
                </TD>
              );
            })}
          </TR>
        ))}
      </>
    );
  }
}
