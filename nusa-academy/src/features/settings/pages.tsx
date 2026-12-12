import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import type { StaffPageProps } from "@/lib/auth/staff";
import { GROUPS } from "./constants";
import { SettingsGroupForm } from "./forms";
import { listSettings } from "./queries";

export async function SettingsPage(_props: StaffPageProps) {
  const { rows, error } = await listSettings();
  const known = new Set(GROUPS.map((g) => g.prefix));
  const groups = [
    ...GROUPS,
    ...[...new Set(rows.map((r) => r.key.split(".")[0]!))].filter((p) => !known.has(p)).map((p) => ({ prefix: p, title: p, note: undefined })),
  ];
  return (
    <>
      <PageHeader
        eyebrow="System"
        title="Settings"
        description="Academy-wide rules. Every change is recorded in the audit log with who made it."
      />
      {error && <Alert tone="danger">Could not load settings: {error}</Alert>}
      <div className="grid gap-6 xl:grid-cols-2">
        {groups.map((g) => {
          const items = rows.filter((r) => r.key.split(".")[0] === g.prefix);
          if (items.length === 0) return null;
          return (
            <Card key={g.prefix}>
              <CardHeader title={g.title} description={g.note} />
              <CardBody>
                <SettingsGroupForm
                  items={items.map((r) => ({
                    key: r.key,
                    value: r.value,
                    description: r.description,
                    updatedBy: r.profiles?.full_name ?? null,
                    updatedAt: r.updated_at,
                  }))}
                />
              </CardBody>
            </Card>
          );
        })}
      </div>
    </>
  );
}
