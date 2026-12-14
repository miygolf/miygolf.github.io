import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import type { StaffPageProps } from "@/lib/auth/staff";
import { GROUPS } from "./constants";
import { SettingsGroupForm } from "./forms";
import { listSettings } from "./queries";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { formatDate } from "@/lib/utils";
import { TermsEditor } from "@/features/terms/editor";
import { getTerms, listTermsVersions } from "@/features/terms/queries";
import { PLACEHOLDERS } from "@/features/terms/render";

type Retention = {
  retention_months: number;
  video_removal_days: number;
  archived_students: number;
  due_for_anonymising: number;
  anonymised: number;
  files_waiting_removal: number;
  files_failing: number;
};

export async function SettingsPage(_props: StaffPageProps) {
  const [{ rows, error }, { data: retention }, terms, versions] = await Promise.all([
    listSettings(),
    (await createClient()).rpc("retention_overview"),
    getTerms(),
    listTermsVersions(),
  ]);
  const r = retention as Retention | null;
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
      <Card className="mt-6" data-testid="terms-settings">
        <CardHeader
          title="Terms & Conditions"
          description="Students and guardians tick to agree when they book a lesson or buy a package. Each agreement is recorded with its version. Publishing a change makes a new version; earlier agreements keep theirs."
        />
        <CardBody className="space-y-5">
          {terms ? (
            <p className="text-sm">
              Current: <strong>version {terms.version}</strong> · {formatDate(terms.published_at)} ·{" "}
              <Link href="/terms" className="font-medium underline underline-offset-2">
                View
              </Link>{" "}
              ·{" "}
              <a href="/terms/pdf" download className="font-medium underline underline-offset-2">
                Download PDF
              </a>
            </p>
          ) : (
            <Alert tone="warning">No terms published yet.</Alert>
          )}
          <Alert tone="info">
            A starting text is provided. Check it with the academy (and its lawyer if needed) before relying on it.
          </Alert>
          <details className="rounded-xl border border-mist px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium">Words filled in from the settings</summary>
            <ul className="mt-3 space-y-1">
              {PLACEHOLDERS.map((p) => (
                <li key={p.key}>
                  <code className="font-mono text-xs">{`{${p.key}}`}</code> — {p.means}
                  {terms ? <span className="text-slate"> (now: {String(terms.values[p.key])})</span> : null}
                </li>
              ))}
            </ul>
          </details>
          <TermsEditor body={terms?.body.trim() ?? ""} next={(terms?.version ?? 0) + 1} />
          {versions.length > 1 && (
            <ul className="divide-y divide-mist text-sm">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <Link href={`/terms?v=${v.version}`} className="font-medium underline underline-offset-2">
                    Version {v.version}
                  </Link>
                  <span className="text-slate">
                    {formatDate(v.published_at)}
                    {v.profiles?.full_name ? ` · ${v.profiles.full_name}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}
