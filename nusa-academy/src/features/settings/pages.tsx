import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import type { StaffPageProps } from "@/lib/auth/staff";
import { GROUPS } from "./constants";
import { SettingsGroupForm } from "./forms";
import { listSettings } from "./queries";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { currentTermsRef } from "@/features/terms/queries";

type Retention = {
  retention_months: number;
  video_removal_days: number;
  archived_students: number;
  due_for_anonymising: number;
  anonymised: number;
  files_waiting_removal: number;
  files_failing: number;
};

export async function SettingsPage({ base }: StaffPageProps) {
  const [{ rows, error }, { data: retention }, terms] = await Promise.all([
    listSettings(),
    (await createClient()).rpc("retention_overview"),
    currentTermsRef(),
  ]);
  const r = retention as Retention | null;
  // The website has its own page.
  const known = new Set([...GROUPS.map((g) => g.prefix), "website"]);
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
      {r && (
        <Card className="mb-6" data-testid="retention">
          <CardHeader
            title="Data clean-up (PDPA)"
            description={`Every evening: archived students are anonymised ${r.retention_months} months after archiving, and swing videos are deleted ${r.video_removal_days} days after video consent is withdrawn.`}
          />
          <CardBody>
            <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs uppercase tracking-wider text-slate">Archived students</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{r.archived_students}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-slate">Due for anonymising</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{r.due_for_anonymising}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-slate">Anonymised</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{r.anonymised}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-slate">Files to remove</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">
                  {r.files_waiting_removal}
                  {r.files_failing > 0 && <span className="ml-1 text-xs font-normal text-danger">({r.files_failing} failing)</span>}
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-xs text-slate">
              To erase one person now (a PDPA request), archive the student, then open them in Students and choose “Erase data”.
              Lesson, package and payment history is kept under “Former student” as financial records.
            </p>
          </CardBody>
        </Card>
      )}
      <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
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
      <Card className="mt-6" data-testid="terms-link">
        <CardHeader
          title="Terms & Conditions"
          description={terms ? `Version ${terms.version} is current. Edit the text and the late-cancellation fee on its own page.` : "No terms published yet."}
        />
        <CardBody>
          <Link href={`${base}/terms`} className={buttonClass("secondary", "sm")}>
            Open Terms &amp; Conditions
          </Link>
        </CardBody>
      </Card>
    </>
  );
}
