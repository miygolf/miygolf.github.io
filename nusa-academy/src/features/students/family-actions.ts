"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/auth/access";
import { failed, invalid, type ActionState } from "@/lib/errors";
import { text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { GENDERS, LEVELS } from "./constants";

const keys = <T extends readonly { key: string }[]>(list: T) => list.map((x) => x.key) as [string, ...string[]];
const phone = z.string().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number, e.g. +60 12-345 6789");

// What a student or their guardian may change themselves. Status, links,
// junior flag and the journey stage stay with the academy (database guards).
const schema = z.object({
  id: z.guid(),
  first_name: z.string({ error: "Enter a first name" }).min(1, "Enter a first name").max(60),
  last_name: z.string().max(60).nullable(),
  gender: z.enum(keys(GENDERS)).nullable(),
  experience_level: z.enum(keys(LEVELS)),
  handicap: z.coerce.number("Handicap must be a number").min(-10, "Handicap must be between -10 and 54").max(54, "Handicap must be between -10 and 54").nullable(),
  home_location_id: z.guid().nullable(),
  goals: z.string().max(2000).nullable(),
  learning_preferences: z.string().max(2000).nullable(),
  medical_notes: z.string().max(2000).nullable(),
  emergency_contact_name: z.string().max(120).nullable(),
  emergency_contact_phone: phone.nullable(),
});

export async function saveGolfProfileAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAccess();
  const parsed = schema.safeParse({
    id: fd.get("id"),
    first_name: text(fd, "first_name"),
    last_name: text(fd, "last_name"),
    gender: text(fd, "gender"),
    experience_level: text(fd, "experience_level") ?? "new_to_golf",
    handicap: text(fd, "handicap"),
    home_location_id: text(fd, "home_location_id"),
    goals: text(fd, "goals"),
    learning_preferences: text(fd, "learning_preferences"),
    medical_notes: text(fd, "medical_notes"),
    emergency_contact_name: text(fd, "emergency_contact_name"),
    emergency_contact_phone: text(fd, "emergency_contact_phone"),
  });
  if (!parsed.success) return invalid(parsed.error.issues, fd);
  const { id, ...d } = parsed.data;
  const supabase = await createClient();
  // RLS lets only the student, their guardians (and staff/coach) update the row.
  const { data, error } = await supabase
    .from("students")
    .update({ ...d, last_name: d.last_name ?? "" })
    .eq("id", id)
    .select("id");
  if (error) return failed(error, fd);
  if (!data || data.length === 0) return { ok: false, error: "You cannot change this profile." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Golf profile saved." };
}
