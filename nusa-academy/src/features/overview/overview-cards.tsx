import { Building2, Dumbbell, GraduationCap, MapPin, UserPlus, Users } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { StatCard } from "@/components/ui/stat-card";
import type { Overview } from "./queries";

export function OverviewCards({ data, error }: { data: Overview | null; error: string | null }) {
  if (error || !data) return <Alert tone="danger">Could not load academy figures{error ? `: ${error}` : ""}.</Alert>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
      <StatCard label="Students" value={data.students_total} hint={`${data.students_active} active · ${data.students_junior} juniors`} icon={GraduationCap} />
      <StatCard label="New (30 days)" value={data.students_new_30d} icon={UserPlus} />
      <StatCard label="Active coaches" value={data.coaches_active} icon={Dumbbell} />
      <StatCard label="Locations" value={data.locations_active} hint={`${data.facilities_active} facilities`} icon={MapPin} />
      <StatCard label="Programmes" value={data.programmes_active} icon={Building2} />
      <StatCard
        label="User accounts"
        value={data.users_total}
        hint={[`${data.parents_total} parents`, data.users_invited ? `${data.users_invited} invited` : ""].filter(Boolean).join(" · ")}
        icon={Users}
      />
    </div>
  );
}
