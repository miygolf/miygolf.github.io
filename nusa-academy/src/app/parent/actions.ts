"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePortal } from "@/lib/auth/access";
import { bookingPath } from "@/lib/auth/signup-next";
import { echo, friendlyError, type ActionState } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

const juniorSchema = z.object({
  first_name: z.string().trim().min(1, "Enter the junior's first name").max(60),
  last_name: z.string().trim().max(60),
  date_of_birth: z.iso.date("Enter a valid date of birth"),
  gender: z.enum(["female", "male", "prefer_not_to_say", ""]),
  relationship: z.enum(["mother", "father", "guardian", "grandparent", "other"]),
  guardian_consent: z.literal(true, { error: "Guardian consent is required to register a junior" }),
  video_consent: z.boolean(),
});

export async function registerJunior(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePortal("parent");
  const parsed = juniorSchema.safeParse({
    first_name: formData.get("first_name"),
    last_name: formData.get("last_name") ?? "",
    date_of_birth: formData.get("date_of_birth"),
    gender: formData.get("gender") ?? "",
    relationship: formData.get("relationship"),
    guardian_consent: formData.get("guardian_consent") === "on",
    video_consent: formData.get("video_consent") === "on",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors, values: echo(formData) };
  }
  const d = parsed.data;
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("register_junior", {
    p_first_name: d.first_name,
    p_last_name: d.last_name,
    p_date_of_birth: d.date_of_birth,
    p_relationship: d.relationship,
    p_guardian_consent: d.guardian_consent,
    p_video_consent: d.video_consent,
    p_gender: d.gender || null,
  });
  if (error) return { ok: false, error: friendlyError(error), values: echo(formData) };
  revalidatePath("/parent");
  const next = bookingPath(formData.get("next"));
  if (next) {
    const q = new URLSearchParams(next.split("?")[1]);
    q.set("student", String(id));
    redirect(`/parent/book?${q}`);
  }
  redirect("/parent?added=1");
}
