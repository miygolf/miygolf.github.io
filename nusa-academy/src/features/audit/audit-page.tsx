import { ClipboardList } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

const TABLES = [
  "user_roles", "role_permissions", "profiles", "system_settings", "students", "coaches", "locations",
  "programmes", "packages", "package_purchases", "credit_ledger", "lesson_sessions", "bookings",
  "booking_attendance", "payments", "refunds", "coach_pay_rules", "coach_earnings", "consent_records",
];
const ACTION_TONE = { insert: "success", update: "info", delete: "danger" } as const;

function changedFields(oldData: Record<string, unknown> | null, newData: Record<string, unknown> | null) {
  if (!oldData || !newData) return [];
  return Object.keys(newData).filter((k) => k !== "updated_at" && JSON.stringify(oldData[k]) !== JSON.stringify(newData[k]));
}

export async function AuditPage({ searchParams }: { searchParams: { table?: string } }) {
  const supabase = await createClient();
  let query = supabase
    .from("audit_logs")
    .select("id, action, table_name, record_id, old_data, new_data, created_at, actor:profiles!audit_logs_actor_id_fkey(full_name)")
    .order("created_at", { ascending: false })
    .limit(150);
  if (searchParams.table && TABLES.includes(searchParams.table)) query = query.eq("table_name", searchParams.table);
  const { data, error } = await query;

  return (
    <>
      <PageHeader eyebrow="Security" title="Audit log" description="Every change to roles, money, bookings and settings — who, what and when. Read-only." />
      <form className="mb-4 flex gap-2">
        <Select name="table" defaultValue={searchParams.table ?? ""} aria-label="Filter by record type" className="sm:w-64">
          <option value="">All record types</option>
          {TABLES.map((t) => (
            <option key={t} value={t}>
              {t.replaceAll("_", " ")}
            </option>
          ))}
        </Select>
        <Button variant="secondary" type="submit">
          Filter
        </Button>
      </form>
      {error && <Alert tone="danger">Could not load the audit log: {error.message}</Alert>}
      <Card>
        {(data ?? []).length === 0 && !error ? (
          <EmptyState icon={ClipboardList} title="No audit entries yet" description="Changes appear here as people use the platform." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>When</TH>
                <TH>Who</TH>
                <TH>Action</TH>
                <TH>Record</TH>
                <TH>Changed</TH>
              </tr>
            </THead>
            <tbody>
              {(data ?? []).map((row) => {
                const actor = (row.actor as unknown as { full_name: string } | null)?.full_name;
                const fields = changedFields(row.old_data as Record<string, unknown> | null, row.new_data as Record<string, unknown> | null);
                return (
                  <TR key={row.id}>
                    <TD className="whitespace-nowrap text-slate">{formatDateTime(row.created_at)}</TD>
                    <TD>{actor ?? <span className="text-slate">System</span>}</TD>
                    <TD>
                      <Badge tone={ACTION_TONE[row.action as keyof typeof ACTION_TONE] ?? "neutral"}>{row.action}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap">
                      {row.table_name.replaceAll("_", " ")}
                      {row.record_id && <span className="ml-1 font-mono text-xs text-slate">{String(row.record_id).slice(0, 8)}</span>}
                    </TD>
                    <TD className="text-xs text-slate">{fields.length ? fields.slice(0, 5).join(", ") : "—"}</TD>
                  </TR>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
