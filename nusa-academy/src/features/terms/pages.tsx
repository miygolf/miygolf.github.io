import Link from "next/link";
import { Download, ExternalLink } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import type { StaffPageProps } from "@/lib/auth/staff";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { SettingsGroupForm } from "@/features/settings/forms";
import { listSettings } from "@/features/settings/queries";
import { TermsEditor } from "./editor";
import { TERMS_SETTING_KEYS, getTerms, listTermsVersions } from "./queries";
import { PLACEHOLDERS } from "./render";

/** Staff tab: the terms text, the settings it quotes (fee %, notice windows) and every published version. */
export async function TermsSettingsPage(_props: StaffPageProps) {
  const supabase = await createClient();
  const [terms, versions, { rows }] = await Promise.all([getTerms(), listTermsVersions(), listSettings()]);
  const counts = await Promise.all(
    versions.map(async (v) => {
      const { count } = await supabase.from("terms_acceptances").select("id", { count: "exact", head: true }).eq("terms_version_id", v.id);
      return count;
    }),
  );
  const ruleRows = TERMS_SETTING_KEYS.map((k) => rows.find((r) => r.key === k)).filter((r) => r !== undefined);

  return (
    <>
      <PageHeader
        eyebrow="System"
        title="Terms & Conditions"
        description="What students and guardians agree to when they book a lesson or buy a package. Each agreement is recorded with its version."
        actions={
          terms ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/terms" target="_blank" className={buttonClass("secondary", "sm")}>
                <ExternalLink className="h-4 w-4" /> View
              </Link>
              <a href="/terms/pdf" download className={buttonClass("secondary", "sm")}>
                <Download className="h-4 w-4" /> PDF
              </a>
            </div>
          ) : undefined
        }
      />
      <div className="space-y-6" data-testid="terms-settings">
        {terms ? (
          <p className="text-sm">
            Current: <strong>version {terms.version}</strong> · published {formatDate(terms.published_at)}
          </p>
        ) : (
          <Alert tone="warning">No terms published yet. Bookings and package purchases are refused until there is a version.</Alert>
        )}

        <Card data-testid="terms-rules">
          <CardHeader
            title="Fee and notice"
            description="The terms quote these numbers, so changing one here changes the text at once (no new version is needed). Fees already charged keep the percentage agreed at the time."
          />
          <CardBody>
            <SettingsGroupForm
              items={ruleRows.map((r) => ({
                key: r.key,
                value: r.value,
                description: r.description,
                updatedBy: r.profiles?.full_name ?? null,
                updatedAt: r.updated_at,
              }))}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Terms text" description="Edit, check the preview, then publish. Earlier versions are kept." />
          <CardBody className="space-y-5">
            <Alert tone="info">A starting text is provided. Check it with the academy (and its lawyer if needed) before relying on it.</Alert>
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
            {terms ? (
              <TermsEditor body={terms.body.trim()} next={terms.version + 1} values={terms.values} />
            ) : (
              <Alert tone="warning">The terms could not be loaded.</Alert>
            )}
          </CardBody>
        </Card>

        <Card data-testid="terms-versions">
          <CardHeader title="Versions" description="Who published each version, and how many agreements were made on it." />
          <CardBody>
            {versions.length === 0 ? (
              <p className="text-sm text-slate">None yet.</p>
            ) : (
              <ul className="divide-y divide-mist text-sm">
                {versions.map((v, i) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span>
                      <Link href={`/terms?v=${v.version}`} className="font-medium underline underline-offset-2">
                        Version {v.version}
                      </Link>
                      {i === 0 && <Badge tone="dark" className="ml-2">current</Badge>}
                    </span>
                    <span className="text-slate">
                      {formatDate(v.published_at)}
                      {v.profiles?.full_name ? ` · ${v.profiles.full_name}` : ""}
                      {counts[i] != null ? ` · ${counts[i]} agreed` : ""}
                      {" · "}
                      <a href={`/terms/pdf?v=${v.version}`} download className="underline underline-offset-2">
                        PDF
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
