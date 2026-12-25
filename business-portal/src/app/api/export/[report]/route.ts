import { requireApi } from "@/lib/api";
import { can } from "@/lib/auth/access";
import { db, one, rpc } from "@/lib/data";
import { logo, reportPdf } from "@/lib/pdf-docs";
import { EXPORTABLE, buildReport } from "@/lib/reports";
import { reportCsv, reportXlsx } from "@/lib/xlsx";
export const dynamic = "force-dynamic";
/** The same report as on the screen, as PDF, Excel or CSV. */
export async function GET(req: Request, { params }: { params: Promise<{ report: string }> }) {
  const a = await requireApi("export", 30); if (a instanceof Response) return a;
  const { report } = await params, q = Object.fromEntries(new URL(req.url).searchParams), f = q.format ?? "pdf";
  if (!EXPORTABLE.includes(report) || !["pdf", "xlsx", "csv"].includes(f)) return new Response("Not found", { status: 404 });
  if (report !== "statement" && !can(a, "reports.export")) return new Response("Your role cannot export reports.", { status: 403 });
  const r = await buildReport(a, report, q); if (!r) return new Response("Not found", { status: 404 });
  const biz = await one((await db()).from("businesses").select("legal_name, logo_path, business_settings(document_accent)").single());
  await rpc("log_activity", { p_action: `export:${report}:${f}` }).catch(() => {}); // keeps a trace of who took data out
  const file = `${r.title} ${r.from} ${r.to}`.replace(/[^\w -]/g, "").replace(/\s+/g, "_"), body = f === "pdf" ? reportPdf(r, biz, await logo(biz.logo_path), (Array.isArray(biz.business_settings) ? biz.business_settings[0] : biz.business_settings)?.document_accent) : f === "xlsx" ? reportXlsx(r, biz.legal_name) : reportCsv(r, biz.legal_name);
  const type = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv; charset=utf-8" }[f]!;
  return new Response(body as BodyInit, { headers: { "content-type": type, "content-disposition": `attachment; filename="${file}.${f}"`, "cache-control": "private, no-store" } });
}
