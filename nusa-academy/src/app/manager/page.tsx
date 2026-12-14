import type { Metadata } from "next";
import { Check } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { LocationSummaryCard } from "@/features/overview/location-summary";
import { OverviewCards } from "@/features/overview/overview-cards";
import { getOverview } from "@/features/overview/queries";
import { can, requirePortal } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Manager overview" };

export default async function ManagerHome() {
  const access = await requirePortal("manager");
  const supabase = await createClient();
  const showOverview = can(access, "students.view") || can(access, "users.view");
  const showLocations = can(access, "locations.manage") || can(access, "students.view") || can(access, "coaches.view");
  const [overview, { data: permissions }] = await Promise.all([
    showOverview ? getOverview() : Promise.resolve(null),
    supabase.from("permissions").select("key, module, name").order("sort_order"),
  ]);
  const mine = (permissions ?? []).filter((p) => access.permissions.includes(p.key));
  const modules = [...new Set(mine.map((p) => p.module as string))];

  return (
    <>
      <PageHeader eyebrow="Manager" title="Academy operations" description="Live figures and the permissions the Super Admin has given you." />
      {overview && (
        <div data-tour="stats">
          <OverviewCards {...overview} />
        </div>
      )}
      {showLocations && (
        <div className="mt-6" data-tour="locations">
          <LocationSummaryCard base="/manager" linkable={can(access, "locations.manage")} />
        </div>
      )}
      <Card className="mt-6" data-tour="permissions">
        <CardHeader title="Your permissions" description="Set by the Super Admin. Ask them if you need more access." />
        <CardBody>
          {mine.length === 0 ? (
            <p className="text-sm text-slate">No academy-wide permissions yet.</p>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {modules.map((m) => (
                <div key={m}>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate">{m}</p>
                  <ul className="mt-2 space-y-1.5">
                    {mine
                      .filter((p) => p.module === m)
                      .map((p) => (
                        <li key={p.key} className="flex items-center gap-2 text-sm">
                          <Check className="h-4 w-4 text-success" aria-hidden="true" /> {p.name}
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </>
  );
}
