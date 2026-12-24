import { requireApi } from "@/lib/api";
import { documentPdf } from "@/lib/pdf-docs";
export const dynamic = "force-dynamic";
/** A document as PDF. Row Level Security decides whether this person may see it. */
export async function GET(req: Request, { params }: { params: Promise<{ type: string; id: string }> }) {
  const a = await requireApi("pdf", 60); if (a instanceof Response) return a;
  const { type, id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const d = await documentPdf(type, id); if (!d) return new Response("Not found", { status: 404 });
  const how = new URL(req.url).searchParams.has("download") ? "attachment" : "inline";
  return new Response(d.bytes as BodyInit, { headers: { "content-type": "application/pdf", "content-disposition": `${how}; filename="${d.number.replace(/[^\w-]/g, "_")}.pdf"`, "cache-control": "private, no-store" } });
}
