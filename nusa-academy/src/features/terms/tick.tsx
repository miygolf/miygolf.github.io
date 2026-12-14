import { Checkbox } from "@/components/ui/form";

/**
 * The "I agree" box shown when booking a lesson or buying a package. It sends
 * the version agreed to; the database refuses the booking or purchase without
 * it (or with an older version).
 */
export function TermsTick({ terms, feePercent }: { terms: { id: string; version: number }; feePercent: number }) {
  return (
    <div className="rounded-xl border border-mist bg-paper/60 px-4 py-3" data-testid="terms-tick">
      <Checkbox
        name="terms_version_id"
        value={terms.id}
        required
        label={
          <>
            I have read and agree to the{" "}
            <a href="/terms" target="_blank" rel="noopener" className="font-medium underline underline-offset-2">
              Terms &amp; Conditions
            </a>{" "}
            (version {terms.version}), including the late cancellation charge
            {feePercent > 0 ? ` of ${feePercent}% for a single lesson` : ""}.{" "}
            <a href="/terms/pdf" download className="whitespace-nowrap text-slate underline underline-offset-2">
              Download PDF
            </a>
          </>
        }
      />
    </div>
  );
}
