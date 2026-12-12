import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { listLocationSummaries } from "@/features/locations/queries";

/** Per-location figures. Rendered only for staff allowed to read them. */
export async function LocationSummaryCard({ base, linkable }: { base: string; linkable: boolean }) {
  const { rows, error } = await listLocationSummaries();
  if (error || rows.length === 0) return null;
  return (
    <Card>
      <CardHeader title="By location" description="Live from the database." />
      <Table>
        <THead>
          <tr>
            <TH>Location</TH>
            <TH className="text-right">Coaches</TH>
            <TH className="text-right">Students</TH>
            <TH className="text-right">Programmes</TH>
            <TH className="hidden text-right sm:table-cell">Open days</TH>
          </tr>
        </THead>
        <tbody>
          {rows.map((l) => (
            <TR key={l.location_id}>
              <TD className="min-w-48">
                {linkable ? (
                  <Link href={`${base}/locations/${l.location_id}`} className="font-medium hover:underline">
                    {l.name}
                  </Link>
                ) : (
                  <span className="font-medium">{l.name}</span>
                )}
                {!l.is_active && <Badge className="ml-2">Closed</Badge>}
              </TD>
              <TD className="text-right tabular-nums">{l.coaches}</TD>
              <TD className="text-right tabular-nums">{l.students}</TD>
              <TD className="text-right tabular-nums">{l.programmes}</TD>
              <TD className="hidden text-right tabular-nums sm:table-cell">{l.open_days}/7</TD>
            </TR>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}
