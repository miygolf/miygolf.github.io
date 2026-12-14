import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Alert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { requireAccess } from "@/lib/auth/access";
import { formatDate } from "@/lib/utils";
import { getTerms } from "@/features/terms/queries";
import { ARTICLE_CLASS, TermsArticleBody } from "@/features/terms/article";

export const metadata: Metadata = { title: "Terms & Conditions" };

/** The academy's terms (signed-in people only, as the database allows). ?v=N shows an earlier version. */
export default async function TermsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAccess();
  const sp = await searchParams;
  const asked = typeof sp.v === "string" && /^\d{1,4}$/.test(sp.v) ? Number(sp.v) : undefined;
  const [terms, current] = await Promise.all([getTerms(asked), asked ? getTerms() : null]);
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/">
        <Logo />
      </Link>
      {!terms ? (
        <Alert tone="warning" className="mt-10">
          The terms and conditions are not available.
        </Alert>
      ) : (
        <article
          className={`mt-10 ${ARTICLE_CLASS}`}
          data-testid="terms"
        >
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Terms &amp; Conditions</h1>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate">
              {terms.values.academy} · Version {terms.version} · {formatDate(terms.published_at)}
            </p>
            <a href={`/terms/pdf${asked ? `?v=${terms.version}` : ""}`} download className={buttonClass("secondary", "sm")}>
              <Download className="h-4 w-4" /> Download PDF
            </a>
          </div>
          {current && current.version !== terms.version && (
            <Alert tone="info">
              This is an earlier version. <Link href="/terms" className="font-medium underline">Read the current version ({current.version})</Link>.
            </Alert>
          )}
          <TermsArticleBody text={terms.text} />
        </article>
      )}
    </div>
  );
}
