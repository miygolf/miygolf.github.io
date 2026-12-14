import Link from "next/link";
import { Layers, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import type { StaffPageProps } from "@/lib/auth/staff";
import { formatMYR } from "@/lib/utils";
import { AUDIENCE_LABEL, CATEGORY_LABEL, minutesLabel } from "./constants";
import { ProgrammeForm, ProgrammeLocationsForm } from "./forms";
import { getProgramme, listProgrammes } from "./queries";

function priceRange(base: number | null, links: { price_myr: number | null; is_active: boolean }[]) {
  const prices = links.filter((l) => l.is_active).map((l) => l.price_myr ?? base).filter((p): p is number => p !== null);
  if (prices.length === 0) return formatMYR(base);
  const min = Math.min(...prices.map(Number));
  const max = Math.max(...prices.map(Number));
  return min === max ? formatMYR(min) : `${formatMYR(min)} – ${formatMYR(max)}`;
}

export async function ProgrammesListPage({ base }: StaffPageProps) {
  const { rows, error } = await listProgrammes();
  const add = (
    <ButtonLink href={`${base}/programmes/new`}>
      <Plus className="h-4 w-4" /> Add programme
    </ButtonLink>
  );
  return (
    <>
      <PageHeader
        eyebrow="Programmes"
        title="Programmes & pricing"
        description="What the academy teaches, lesson length, group size, and the price at each location."
        actions={add}
      />
      {error && <Alert tone="danger">Could not load programmes: {error}</Alert>}
      <Card>
        {!error && rows.length === 0 ? (
          <EmptyState icon={Layers} title="No programmes yet" description="Create a programme such as a private lesson or junior group, then choose where it runs." action={add} />
        ) : (
          <>
            {/* Phones: cards */}
            <ul className="divide-y divide-mist md:hidden">
              {rows.map((p) => (
                <li key={p.id}>
                  <Link href={`${base}/programmes/${p.id}`} className="block px-5 py-4 hover:bg-paper/60">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-medium">{p.name}</p>
                      {!p.is_active && <Badge>Inactive</Badge>}
                    </div>
                    <p className="mt-0.5 text-sm text-slate">
                      {CATEGORY_LABEL[p.category]} · {minutesLabel(p.default_duration_minutes)} · up to {p.max_participants}
                    </p>
                    <p className="mt-1 text-sm font-medium tabular-nums">
                      {priceRange(p.base_price_myr, p.programme_locations)}{" "}
                      <span className="font-normal text-slate">· {p.programme_locations.length} location{p.programme_locations.length === 1 ? "" : "s"}</span>
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
            {/* Larger screens: table */}
            <div className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Programme</TH>
                    <TH>For</TH>
                    <TH>Length</TH>
                    <TH>Students</TH>
                    <TH>Price</TH>
                    <TH>Locations</TH>
                    <TH>Booking</TH>
                  </tr>
                </THead>
                <tbody>
                  {rows.map((p) => (
                    <TR key={p.id}>
                      <TD>
                        <Link href={`${base}/programmes/${p.id}`} className="font-medium hover:underline">
                          {p.name}
                        </Link>
                        <p className="text-xs text-slate">{CATEGORY_LABEL[p.category]}</p>
                      </TD>
                      <TD>{AUDIENCE_LABEL[p.audience]}</TD>
                      <TD className="whitespace-nowrap">{minutesLabel(p.default_duration_minutes)}</TD>
                      <TD className="tabular-nums">{p.max_participants === 1 ? "1-to-1" : `up to ${p.max_participants}`}</TD>
                      <TD className="whitespace-nowrap tabular-nums">{priceRange(p.base_price_myr, p.programme_locations)}</TD>
                      <TD className="tabular-nums">{p.programme_locations.length}</TD>
                      <TD>
                        <div className="flex flex-wrap gap-1.5">
                          {!p.is_active ? <Badge>Inactive</Badge> : p.auto_booking_enabled ? <Badge tone="info">Auto</Badge> : <Badge>Approval</Badge>}
                        </div>
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </div>
          </>
        )}
      </Card>
    </>
  );
}

export function NewProgrammePage({ base }: StaffPageProps) {
  return (
    <>
      <BackLink href={`${base}/programmes`} label="Programmes" />
      <PageHeader eyebrow="Programmes" title="Add a programme" description="Next you choose the locations where it runs and their prices." />
      <Card>
        <CardBody className="py-6">
          <ProgrammeForm base={base} />
        </CardBody>
      </Card>
    </>
  );
}

export async function ProgrammeDetailPage({ base, id, created }: StaffPageProps & { id: string; created?: boolean }) {
  const data = await getProgramme(id);
  if (!data) {
    return (
      <>
        <BackLink href={`${base}/programmes`} label="Programmes" />
        <Card>
          <EmptyState icon={Layers} title="Programme not found" />
        </Card>
      </>
    );
  }
  const { programme: p, links, locations } = data;
  return (
    <>
      <BackLink href={`${base}/programmes`} label="Programmes" />
      <PageHeader
        eyebrow="Programme"
        title={p.name}
        description={`${CATEGORY_LABEL[p.category]} · ${minutesLabel(p.default_duration_minutes)} · ${p.max_participants === 1 ? "1-to-1" : `up to ${p.max_participants} students`}`}
        actions={p.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
      />
      {created && (
        <Alert tone="success" className="mb-6">
          Programme created. Now choose where it runs.
        </Alert>
      )}
      {links.length === 0 && !created && (
        <Alert tone="warning" className="mb-6">
          Not offered at any location yet — students cannot book it.
        </Alert>
      )}
      <div className="grid gap-6 2xl:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
        <Card>
          <CardHeader title="Locations & prices" description="Tick where this programme runs. A location price replaces the base price there." />
          <CardBody>
            <ProgrammeLocationsForm programmeId={p.id} basePrice={p.base_price_myr} locations={locations} links={links} />
          </CardBody>
        </Card>
        <Card className="2xl:order-first">
          <CardHeader title="Details" />
          <CardBody className="py-5">
            <ProgrammeForm base={base} programme={p} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
