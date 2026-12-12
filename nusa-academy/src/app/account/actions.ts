"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/auth/access";
import { friendlyError, type ActionState } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

const profileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(120),
  phone: z
    .string()
    .trim()
    .max(20)
    .refine((v) => v === "" || /^\+?[0-9 ()-]{7,20}$/.test(v), "Enter a valid phone number"),
  preferred_language: z.enum(["en", "ms"]),
});

export async function updateProfile(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const access = await requireAccess();
  const parsed = profileSchema.safeParse({
    full_name: formData.get("full_name"),
    phone: formData.get("phone") ?? "",
    preferred_language: formData.get("preferred_language"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ ...parsed.data, phone: parsed.data.phone || null })
    .eq("id", access.user_id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile saved." };
}

export async function givePdpaConsent(): Promise<void> {
  await requireAccess();
  const supabase = await createClient();
  const { error } = await supabase.rpc("give_pdpa_consent");
  if (error) throw new Error(friendlyError(error));
  revalidatePath("/account");
}

export async function withdrawConsent(formData: FormData): Promise<void> {
  const access = await requireAccess();
  const id = z.uuid().parse(formData.get("id"));
  const supabase = await createClient();
  const { error } = await supabase
    .from("consent_records")
    .update({ withdrawn_at: new Date().toISOString() })
    .eq("id", id)
    .eq("profile_id", access.user_id)
    .is("withdrawn_at", null);
  if (error) throw new Error(friendlyError(error));
  revalidatePath("/account");
}
