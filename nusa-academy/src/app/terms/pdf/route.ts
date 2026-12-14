import { getAccess } from "@/lib/auth/access";
import { termsPdf } from "@/features/terms/document";
import { getTerms } from "@/features/terms/queries";

/** The terms as a PDF download (current version, or ?v=N). Signed-in people only. */
export async function GET(req: Request) {
  if (!(await getAccess())) return new Response("Sign in first", { status: 401 });
  const v = new URL(req.url).searchParams.get("v");
  const terms = await getTerms(v && /^\d{1,4}$/.test(v) ? Number(v) : undefined);
  if (!terms) return new Response("Not found", { status: 404 });
  const slug = terms.values.academy.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "academy";
  return new Response(termsPdf(terms) as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${slug}-terms-v${terms.version}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
