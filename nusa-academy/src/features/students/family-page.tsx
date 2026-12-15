import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { KidPicker, NoKid, pickKid } from "@/features/coaching/pages";
import { stageName } from "@/features/coaching/constants";
import type { Access } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { GolfProfileForm, type GolfProfile } from "./family-form";
import { BRAND } from "@/lib/brand";

type SP = Record<string, string | string[] | undefined>;

export async function FamilyGolfProfilePage({ access, portal, sp }: { access: Access; portal: "student" | "parent"; sp: SP }) {
  const { kids, kid } = await pickKid(access, portal, sp);
  const title = portal === "parent" ? "Golf profiles" : "Golf profile";
  if (!kid) {
    return (
      <>
        <PageHeader eyebrow={BRAND.journey} title={title} />
        <NoKid portal={portal} />
      </>
    );
  }
  const supabase = await createClient();
  const [{ data: s }, { data: locations }, { data: coaches }] = await Promise.all([
    supabase
      .from("students")
      .select("id, first_name, last_name, gender, experience_level, handicap, home_location_id, goals, learning_preferences, medical_notes, emergency_contact_name, emergency_contact_phone, date_of_birth, is_junior, nusa_stage")
      .eq("id", kid.id)
      .single(),
    supabase.from("locations").select("id, name").eq("is_active", true).order("name"),
    supabase.from("student_coaches").select("is_primary, coaches(display_name)").eq("student_id", kid.id),
  ]);
  if (!s) return <NoKid portal={portal} />;
  const coachNames = ((coaches ?? []) as unknown as { is_primary: boolean; coaches: { display_name: string } | null }[])
    .filter((c) => c.coaches)
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
    .map((c) => c.coaches!.display_name);

  return (
    <>
      <PageHeader
        eyebrow={BRAND.journey}
        title={title}
        description={portal === "parent" ? "Keep your junior's details up to date for their coach." : "Tell your coach about your game, and keep your details up to date."}
      />
      <KidPicker kids={kids} current={kid.id} path={`/${portal}/profile`} />
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <Card>
          <CardHeader title={`${s.first_name} ${s.last_name}`.trim()} description="Saved straight to the academy record." />
          <CardBody>
            <GolfProfileForm key={s.id} profile={s as GolfProfile} locations={locations ?? []} />
          </CardBody>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Set by the academy" />
            <CardBody className="space-y-3 text-sm">
              <p className="flex items-center justify-between gap-3">
                <span className="text-slate">{BRAND.short} stage</span>
                <Badge tone="dark">{stageName(s.nusa_stage)}</Badge>
              </p>
              <p className="flex items-center justify-between gap-3">
                <span className="text-slate">Coach</span>
                <span className="text-right">{coachNames.length ? coachNames.join(", ") : "Not assigned yet"}</span>
              </p>
              <p className="flex items-center justify-between gap-3">
                <span className="text-slate">Date of birth</span>
                <span>{s.date_of_birth ? formatDate(s.date_of_birth) : "Not given"}</span>
              </p>
              <p className="flex items-center justify-between gap-3">
                <span className="text-slate">Group</span>
                <span>{s.is_junior ? "Junior" : "Adult"}</span>
              </p>
            </CardBody>
          </Card>
          <Alert tone="info">To correct a date of birth, or to stop lessons, please contact the academy.</Alert>
        </div>
      </div>
    </>
  );
}
