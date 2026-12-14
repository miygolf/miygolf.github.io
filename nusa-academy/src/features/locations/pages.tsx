import Link from "next/link";
import { CalendarX2, Clock, MapPin, Plus, Warehouse } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { can } from "@/lib/auth/access";
import type { StaffPageProps } from "@/lib/auth/staff";
import { formatDate, formatMYR } from "@/lib/utils";
import { deleteClosureAction, deleteFacilityAction, setLocationActiveAction } from "./actions";
import { FACILITY_LABEL, WEEKDAYS, hhmm } from "./constants";
import { ClosureForm, FacilityEditor, FacilityForm, HoursForm, LocationForm } from "./forms";
import { getLocation, listLocationSummaries } from "./queries";

export async function LocationsListPage({ base }: StaffPageProps) {
  const { rows, error } = await listLocationSummaries();
  return (
    <>
      <PageHeader
        eyebrow="Locations"
        title="Coaching locations"
        description="Where lessons happen: address, opening hours, closures, facilities and booking capacity."
        actions={
          <ButtonLink href={`${base}/locations/new`}>
            <Plus className="h-4 w-4" /> Add location
          </ButtonLink>
        }
      />
      {error && <Alert tone="danger">Could not load locations: {error}</Alert>}
      {!error && rows.length === 0 && (
        <Card>
          <EmptyState
            icon={MapPin}
            title="No locations yet"
            description="Add the first place where your coaches teach. Students choose a location when they book."
            action={
              <ButtonLink href={`${base}/locations/new`}>
                <Plus className="h-4 w-4" /> Add location
              </ButtonLink>
            }
          />
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((l) => (
          <Link key={l.location_id} href={`${base}/locations/${l.location_id}`} className="group">
            <Card className="h-full p-5 transition group-hover:border-silver group-hover:shadow-[var(--shadow-pop)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{l.name}</p>
                  <p className="text-sm text-slate">{l.city}</p>
                </div>
                {l.is_active ? <Badge tone="success">Open</Badge> : <Badge>Closed</Badge>}
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                {[
                  ["Coaches", l.coaches],
                  ["Students", l.students],
                  ["Programmes", l.programmes],
                ].map(([k, v]) => (
                  <div key={k as string} className="rounded-xl bg-paper px-2 py-2">
                    <dd className="text-lg font-semibold tabular-nums">{v}</dd>
                    <dt className="text-[0.7rem] text-slate">{k}</dt>
                  </div>
                ))}
              </dl>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={l.open_days ? "neutral" : "warning"}>{l.open_days ? `Open ${l.open_days} days/week` : "No opening hours"}</Badge>
                <Badge>{l.facilities} {l.facilities === 1 ? "facility" : "facilities"}</Badge>
                <Badge tone={l.auto_booking_enabled ? "info" : "neutral"}>{l.auto_booking_enabled ? "Auto booking" : "Approval needed"}</Badge>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}

export function NewLocationPage({ base }: StaffPageProps) {
  return (
    <>
      <BackLink href={`${base}/locations`} label="Locations" />
      <PageHeader eyebrow="Locations" title="Add a location" description="You can add opening hours, facilities and closures next." />
      <Card>
        <CardBody className="py-6">
          <LocationForm base={base} />
        </CardBody>
      </Card>
    </>
  );
}

export async function LocationDetailPage({ access, base, id, created }: StaffPageProps & { id: string; created?: boolean }) {
  const data = await getLocation(id);
  if (!data) {
    return (
      <>
        <BackLink href={`${base}/locations`} label="Locations" />
        <Card>
          <EmptyState icon={MapPin} title="Location not found" description="It may have been removed." />
        </Card>
      </>
    );
  }
  const { location: l, hours, closures, facilities, programmes, coaches } = data;
  const canProgrammes = can(access, "programmes.manage");

  return (
    <>
      <BackLink href={`${base}/locations`} label="Locations" />
      <PageHeader
        eyebrow="Location"
        title={l.name}
        description={[l.address_line1, l.address_line2, [l.postcode, l.city].filter(Boolean).join(" "), l.state].filter(Boolean).join(", ")}
        actions={
          <>
            {l.is_active ? <Badge tone="success">Open</Badge> : <Badge>Closed</Badge>}
            <ConfirmAction
              trigger={l.is_active ? "Close location" : "Reopen location"}
              title={l.is_active ? `Close ${l.name}?` : `Reopen ${l.name}?`}
              description={
                l.is_active
                  ? "Students will no longer see or book this location. Existing records stay. Not allowed while lessons are scheduled here."
                  : "Students will be able to see and book this location again."
              }
              confirmLabel={l.is_active ? "Close location" : "Reopen"}
              confirmVariant={l.is_active ? "danger" : "primary"}
              action={setLocationActiveAction}
              hidden={{ id: l.id, active: String(!l.is_active) }}
            />
          </>
        }
      />
      {created && (
        <Alert tone="success" className="mb-6">
          Location created. Next: set its opening hours and add facilities.
        </Alert>
      )}
      {hours.length === 0 && (
        <Alert tone="warning" className="mb-6">
          No opening hours yet — students cannot book here until you set them.
        </Alert>
      )}

      <div className="grid gap-6 2xl:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Opening hours" description="Lessons can only be booked inside these hours." />
            <CardBody>
              <HoursForm locationId={l.id} hours={hours} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Closures" description="Public holidays, maintenance, tournaments. No bookings on these days." />
            <CardBody className="space-y-4">
              {closures.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-slate">
                  <CalendarX2 className="h-4 w-4" aria-hidden="true" /> No upcoming closures.
                </p>
              ) : (
                <ul className="divide-y divide-mist rounded-xl border border-mist">
                  {closures.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">
                          {formatDate(c.starts_on)}
                          {c.ends_on !== c.starts_on && ` – ${formatDate(c.ends_on)}`}
                        </p>
                        {c.reason && <p className="text-xs text-slate">{c.reason}</p>}
                      </div>
                      <ConfirmAction
                        trigger="Remove"
                        triggerVariant="ghost"
                        title="Remove this closure?"
                        description="The location becomes bookable on these days again."
                        confirmLabel="Remove"
                        action={deleteClosureAction}
                        hidden={{ id: c.id }}
                      />
                    </li>
                  ))}
                </ul>
              )}
              <ClosureForm locationId={l.id} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Facilities" description="Bays, greens and rooms used for lessons." />
            <CardBody className="space-y-4">
              {facilities.length === 0 ? (
                <p className="text-sm text-slate">No facilities yet.</p>
              ) : (
                <ul className="divide-y divide-mist rounded-xl border border-mist">
                  {facilities.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                      <Warehouse className="h-4 w-4 text-silver" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{f.name}</p>
                        <p className="text-xs text-slate">
                          {FACILITY_LABEL[f.facility_type]} · capacity {f.capacity}
                          {f.notes ? ` · ${f.notes}` : ""}
                        </p>
                      </div>
                      {f.is_bookable && <Badge tone="info">Exclusive</Badge>}
                      {!f.is_active && <Badge>Not in use</Badge>}
                      <ConfirmAction
                        trigger="Delete"
                        triggerVariant="ghost"
                        title={`Delete ${f.name}?`}
                        description="Facilities that already have lessons cannot be deleted — switch them off instead."
                        confirmLabel="Delete"
                        confirmVariant="danger"
                        action={deleteFacilityAction}
                        hidden={{ id: f.id }}
                      />
                      <FacilityEditor locationId={l.id} facility={f} />
                    </li>
                  ))}
                </ul>
              )}
              <div className="rounded-xl border border-dashed border-mist p-4">
                <p className="mb-3 text-sm font-semibold">Add a facility</p>
                <FacilityForm locationId={l.id} />
              </div>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Programmes here"
              description="Prices are set on each programme."
              action={
                canProgrammes ? (
                  <ButtonLink href={`${base}/programmes`} size="sm" variant="secondary">
                    Programmes
                  </ButtonLink>
                ) : undefined
              }
            />
            <CardBody>
              {programmes.length === 0 ? (
                <p className="text-sm text-slate">No programmes offered here yet.</p>
              ) : (
                <ul className="space-y-2">
                  {programmes.map((p) => (
                    <li key={p.programmes!.id} className="flex items-center justify-between gap-3 text-sm">
                      {canProgrammes ? (
                        <Link href={`${base}/programmes/${p.programmes!.id}`} className="font-medium hover:underline">
                          {p.programmes!.name}
                        </Link>
                      ) : (
                        <span className="font-medium">{p.programmes!.name}</span>
                      )}
                      <span className="tabular-nums text-slate">
                        {formatMYR(p.price_myr ?? p.programmes!.base_price_myr)}
                        {(!p.is_active || !p.programmes!.is_active) && " · off"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Coaches here" description="Assign coaches on each coach's page." />
            <CardBody>
              {coaches.length === 0 ? (
                <p className="text-sm text-slate">No coaches assigned yet.</p>
              ) : (
                <ul className="space-y-2">
                  {coaches.map((c) => (
                    <li key={c.coaches!.id} className="flex items-center justify-between gap-3 text-sm">
                      {can(access, "coaches.view") ? (
                        <Link href={`${base}/coaches/${c.coaches!.id}`} className="font-medium hover:underline">
                          {c.coaches!.display_name}
                        </Link>
                      ) : (
                        <span className="font-medium">{c.coaches!.display_name}</span>
                      )}
                      <span className="flex gap-1.5">
                        {c.is_primary && <Badge tone="silver">Home base</Badge>}
                        {!c.coaches!.is_active && <Badge>Inactive</Badge>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Details" description="Address, contacts and booking rules." />
            <CardBody className="py-5">
              <LocationForm base={base} location={l} />
            </CardBody>
          </Card>
          <WeekSummary hours={hours} />
        </div>
      </div>
    </>
  );
}

function WeekSummary({ hours }: { hours: { weekday: number; opens_at: string; closes_at: string }[] }) {
  if (hours.length === 0) return null;
  return (
    <p className="flex items-start gap-2 text-xs text-slate">
      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        {WEEKDAYS.map(({ day, short }) => {
          const r = hours.filter((h) => h.weekday === day);
          return `${short} ${r.length ? r.map((x) => `${hhmm(x.opens_at)}–${hhmm(x.closes_at)}`).join(", ") : "closed"}`;
        }).join(" · ")}
      </span>
    </p>
  );
}
