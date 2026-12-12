import { z } from "zod";
import { receiptPdf } from "@/features/finance/documents";
import { academyName, getPayment } from "@/features/finance/queries";
import { getAccess } from "@/lib/auth/access";

/** Receipt PDF for a verified payment. RLS decides who may read it (payer, guardians, finance staff). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.guid().safeParse(id).success) return new Response("Not found", { status: 404 });
  if (!(await getAccess())) return new Response("Sign in first", { status: 401 });
  const payment = await getPayment(id);
  if (!payment || !payment.receipt_number) return new Response("Not found", { status: 404 });
  const pdf = receiptPdf(payment, await academyName());
  return new Response(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="receipt-${payment.receipt_number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
