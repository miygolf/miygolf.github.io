// Places where outside services plug in later. Both are deliberately switched off: nothing here pretends to work.
import type { Row } from "@/lib/data";

/** Reads a receipt photo. Whatever it returns is only a suggestion for the expense form; a person checks and saves it. */
export interface ReceiptExtractor { extract(image: Blob): Promise<{ supplier?: string; date?: string; amount?: string; tax?: string; reference?: string; confidence: number }> }
export const receiptExtractor: ReceiptExtractor | null = null;

/** Sends a prepared e-Invoice to MyInvois. Only its server-side answer may mark a document as valid (einvoice_authority_update). */
export interface EInvoiceProvider {
  submit(einvoiceId: string): Promise<{ submissionReference: string; documentUuid: string }>;
  status(documentUuid: string): Promise<{ status: "submitted" | "valid" | "rejected" | "cancelled"; validatedAt?: string; reason?: string }>;
  cancel(documentUuid: string, reason: string): Promise<void>;
}
export const einvoiceProvider: EInvoiceProvider | null = null;

/** Details an e-Invoice needs that are still missing. Field list only: no dates or thresholds are assumed here. */
export function einvoiceGaps(biz: Row, buyer?: Row | null): { seller: string[]; buyer: string[] } {
  const miss = (x: Row, l: [string, string][]) => l.filter(([k]) => !x[k]).map(([, n]) => n);
  return {
    seller: miss(biz, [["legal_name", "Registered name"], ["tin", "Tax number (TIN)"], ["registration_number", "SSM number"], ["msic_code", "MSIC code"], ["address", "Address"], ["city", "City"], ["state", "State"], ["phone", "Phone"]]),
    buyer: buyer ? miss(buyer, [["name", "Name"], ["tax_identification", "Tax number (TIN)"], ["id_number", "ID number"], ["address", "Address"], ["phone", "Phone"]]) : [],
  };
}
