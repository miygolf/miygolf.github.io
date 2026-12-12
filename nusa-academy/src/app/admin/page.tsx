import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { LocationSummaryCard } from "@/features/overview/location-summary";
import { OverviewCards } from "@/features/overview/overview-cards";
import { getOverview, getSetupChecklist } from "@/features/overview/queries";
import { requirePortal } from "@/lib/auth/access";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Academy overview" };

export default async function AdminHome() {
  const access = await requirePortal("admin");
  const [overview, checklist] = await Promise.all([getOverview(), getSetupChecklist()]);
  const first = access.full_name.split(" ")[0] || "there";

  return (
    <>
      <PageHeader eyebrow="Super Admin" title={`Good to see you, ${first}`} description="Live figures from the academy database." />
      <OverviewCards {...overview} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader title="Academy setup" description={`${checklist.filter((i) => i.done).length} of ${checklist.length} done. Complete these before opening bookings.`} />
          <CardBody className="space-y-1">
            {checklist.map((item) => {
              const Icon = item.done ? CheckCircle2 : Circle;
              const content = (
                <>
                  <Icon className={cn("h-5 w-5 shrink-0", item.done ? "text-success" : "text-silver")} aria-hidden="true" />
                  <span className={cn("flex-1 text-sm", item.done && "text-slate line-through")}>{item.label}</span>
                  {item.optional && <Badge>Optional</Badge>}
                  {item.phase && !item.done && <Badge tone="silver">Phase {item.phase}</Badge>}
                </>
              );
              return item.href ? (
                <Link key={item.label} href={item.href} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-paper">
                  {content}
                </Link>
              ) : (
                <div key={item.label} className="flex items-center gap-3 rounded-xl px-2 py-2.5">
                  {content}
                </div>
              );
            })}
          </CardBody>
        </Card>
        <div className="space-y-6">
          <LocationSummaryCard base="/admin" linkable />
          <Card>
            <CardHeader title="Revenue, bookings & retention" description="Arrives with the modules that produce the data." />
            <CardBody className="text-sm text-slate">
              Monthly revenue, package sales, coach performance and retention appear here once packages, payments and attendance (Phase 4)
              are live. No placeholder numbers are shown in the meantime. Lessons and requests are on the Schedule page.
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
