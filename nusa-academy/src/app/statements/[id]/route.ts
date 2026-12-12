import { z } from "zod";
import { statementPdf } from "@/features/finance/documents";
import { academyName, earnings, statements } from "@/features/finance/queries";
import { getAccess } from "@/lib/auth/access";

/** Coach pay statement PDF. RLS decides who may read it (the coach, finance staff). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.guid().safeParse(id).success) return new Response("Not found", { status: 404 });
  if (!(await getAccess())) return new Response("Sign in first", { status: 401 });
  const st = (await statements({ id })).rows[0];
  if (!st) return new Response("Not found", { status: 404 });
  const lines = await earnings({ statementId: st.id });
  const pdf = statementPdf(st, lines.rows, await academyName());
  const ym = st.period_month.slice(0, 7);
  return new Response(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="statement-${ym}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
