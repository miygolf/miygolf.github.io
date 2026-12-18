import type { Metadata } from "next";
import { AvatarUploader } from "@/components/clients/avatar-uploader";
import { ProfileForm } from "@/components/clients/profile-form";
import { SignOutButton } from "@/components/shell/sign-out-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActiveClient } from "@/lib/auth/session";
import { updateMyProfile } from "@/lib/clients/actions";
import { signedUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import type { ClientRow } from "@/types/rows";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const me = await requireActiveClient();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("full_name, phone, experience_level, handicap, goals, avatar_path").eq("id", me.id).single<Pick<ClientRow, "full_name" | "phone" | "experience_level" | "handicap" | "goals" | "avatar_path">>();
  const avatar = await signedUrls(supabase, "avatars", [data?.avatar_path]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Your profile</h1>
      <Card>
        <CardHeader><CardTitle>Photo</CardTitle><CardDescription>JPEG, PNG or WebP, up to 2 MB. Only you and your coach can see it.</CardDescription></CardHeader>
        <CardContent><AvatarUploader name={me.fullName} url={avatar.get(data?.avatar_path ?? "") ?? null} /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Details</CardTitle><CardDescription>Signed in as {me.email}</CardDescription></CardHeader>
        <CardContent>
          <ProfileForm
            defaults={{ fullName: data?.full_name ?? me.fullName, phone: data?.phone ?? "", experienceLevel: data?.experience_level ?? "", handicap: data?.handicap?.toString() ?? "", goals: data?.goals ?? "" }}
            onSave={updateMyProfile}
          />
        </CardContent>
      </Card>
      <div className="flex justify-center pb-2"><SignOutButton variant="outline" /></div>
    </div>
  );
}
