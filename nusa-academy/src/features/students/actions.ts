"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/access";
import { failed, friendlyError, invalid, type ActionState } from "@/lib/errors";
import { kickOutbox } from "@/lib/notify/outbox";
import { checked, staffBase, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { GENDERS, LEVELS, RELATIONSHIPS, STATUSES } from "./constants";

const PERM = "students.manage";
const refresh = () => revalidatePath("/", "layout");
const keys = <T extends readonly { key: string }[]>(list: T) => list.map((x) => x.key) as [string, ...string[]];

const phone = z.string().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number, e.g. +60 12-345 6789");
const today = () => new Date().toISOString().slice(0, 10);
const dob = z.iso.date("Enter a valid date of birth").refine((d) => d <= today() && d >= "1900-01-01", "Enter a valid date of birth");
const isJunior = (d: string | null) => {
  if (!d) return false;
  const limit = new Date();
  limit.setFullYear(limit.getFullYear() - 18);
  return d > limit.toISOString().slice(0, 10);
};

const personSchema = z.object({
  first_name: z.string({ error: "Enter a first name" }).min(1, "Enter a first name").max(60),
  last_name: z.string().max(60).nullable(),
  date_of_birth: dob.nullable(),
  gender: z.enum(keys(GENDERS)).nullable(),
  experience_level: z.enum(keys(LEVELS)),
  home_location_id: z.guid().nullable(),
  contact_email: z.email("Enter a valid email address").max(200).nullable(),
  contact_phone: phone.nullable(),
  emergency_contact_name: z.string().max(120).nullable(),
  emergency_contact_phone: phone.nullable(),
});

function readPerson(fd: FormData) {
  return personSchema.safeParse({
    first_name: text(fd, "first_name"),
    last_name: text(fd, "last_name"),
    date_of_birth: text(fd, "date_of_birth"),
    gender: text(fd, "gender"),
    experience_level: text(fd, "experience_level") ?? "new_to_golf",
    home_location_id: text(fd, "home_location_id"),
    contact_email: text(fd, "contact_email"),
    contact_phone: text(fd, "contact_phone"),
    emergency_contact_name: text(fd, "emergency_contact_name"),
    emergency_contact_phone: text(fd, "emergency_contact_phone"),
  });
}

const consentSchema = z.object({
  consent_method: z.enum(["paper_form", "verbal", "email"], { error: "Choose how consent was given" }),
  consent_given_by: z.string({ error: "Enter who gave consent" }).min(2, "Enter who gave consent").max(120),
  confirm: z.literal(true, { error: "Confirm that consent was obtained" }),
});

export async function createStudentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const base = staffBase(fd);
  let id: string;
  try {
    await requirePermission(PERM);
    const person = readPerson(fd);
    if (!person.success) return invalid(person.error.issues, fd);
    const p = person.data;
    if (isJunior(p.date_of_birth) && !p.emergency_contact_phone && !p.contact_phone) {
      return invalid([{ path: ["emergency_contact_phone"], message: "For a junior, enter a parent / guardian phone number" }], fd);
    }
    const consent = consentSchema.safeParse({
      consent_method: text(fd, "consent_method"),
      consent_given_by: text(fd, "consent_given_by"),
      confirm: checked(fd, "consent_confirm"),
    });
    if (!consent.success) return invalid(consent.error.issues, fd);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("staff_create_student", {
      p_first_name: p.first_name,
      p_last_name: p.last_name ?? "",
      p_date_of_birth: p.date_of_birth,
      p_gender: p.gender,
      p_experience_level: p.experience_level,
      p_home_location_id: p.home_location_id,
      p_contact_email: p.contact_email,
      p_contact_phone: p.contact_phone,
      p_emergency_name: p.emergency_contact_name,
      p_emergency_phone: p.emergency_contact_phone,
      p_consent_method: consent.data.consent_method,
      p_consent_given_by: consent.data.consent_given_by,
      p_video_consent: checked(fd, "video_consent"),
    });
    if (error) return failed(error, fd);
    id = data as string;
  } catch (e) {
    return failed(e, fd);
  }
  refresh();
  redirect(`${base}/students/${id}?created=1`);
}

const golfSchema = z.object({
  handicap: z.coerce.number({ error: "Handicap must be a number" }).min(-10, "Handicap: -10 to 54").max(54, "Handicap: -10 to 54").nullable(),
  goals: z.string().max(2000).nullable(),
  learning_preferences: z.string().max(2000).nullable(),
  medical_notes: z.string().max(2000).nullable(),
});

export async function updateStudentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const person = readPerson(fd);
    if (!person.success) return invalid(person.error.issues, fd);
    const golf = golfSchema.safeParse({
      handicap: text(fd, "handicap"),
      goals: text(fd, "goals"),
      learning_preferences: text(fd, "learning_preferences"),
      medical_notes: text(fd, "medical_notes"),
    });
    if (!golf.success) return invalid(golf.error.issues, fd);
    const p = person.data;
    const update = {
      ...p,
      last_name: p.last_name ?? "",
      ...golf.data,
      // Junior flag follows the date of birth when one is known.
      ...(p.date_of_birth ? { is_junior: isJunior(p.date_of_birth) } : {}),
    };
    const supabase = await createClient();
    const { error } = await supabase.from("students").update(update).eq("id", id);
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: "Student saved." };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function setStudentStatusAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const status = z.enum(keys(STATUSES)).parse(fd.get("status"));
    const supabase = await createClient();
    const { error } = await supabase.from("students").update({ status }).eq("id", id);
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Status updated." };
  } catch (e) {
    return failed(e);
  }
}

export async function linkGuardianAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const student = z.guid().parse(fd.get("student_id"));
    const parsed = z
      .object({
        email: z.email("Enter the parent's email address"),
        relationship: z.enum(keys(RELATIONSHIPS)),
      })
      .safeParse({ email: text(fd, "email"), relationship: text(fd, "relationship") ?? "guardian" });
    if (!parsed.success) return invalid(parsed.error.issues, fd);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("link_guardian", {
      p_student_id: student,
      p_parent_email: parsed.data.email,
      p_relationship: parsed.data.relationship,
      p_can_book: checked(fd, "can_book"),
    });
    if (error) return failed(error, fd);
    refresh();
    return { ok: true, message: `${data} linked as guardian.` };
  } catch (e) {
    return failed(e, fd);
  }
}

export async function unlinkGuardianAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const student_id = z.guid().parse(fd.get("student_id"));
    const parent_id = z.guid().parse(fd.get("parent_id"));
    const supabase = await createClient();
    const { error } = await supabase.from("parent_students").delete().eq("student_id", student_id).eq("parent_id", parent_id);
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Guardian removed." };
  } catch (e) {
    return failed(e);
  }
}

export async function assignCoachAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const student_id = z.guid().parse(fd.get("student_id"));
    const coach_id = z.guid({ error: "Choose a coach" }).parse(fd.get("coach_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("assign_student_coach", {
      p_student_id: student_id,
      p_coach_id: coach_id,
      p_is_primary: checked(fd, "is_primary"),
    });
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Coach assigned." };
  } catch (e) {
    return failed(e);
  }
}

export async function removeCoachAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const student_id = z.guid().parse(fd.get("student_id"));
    const coach_id = z.guid().parse(fd.get("coach_id"));
    const supabase = await createClient();
    const { error } = await supabase.from("student_coaches").delete().eq("student_id", student_id).eq("coach_id", coach_id);
    if (error) return failed(error);
    refresh();
    return { ok: true, message: "Coach removed." };
  } catch (e) {
    return failed(e);
  }
}

/** Records the withdrawal of a consent that staff recorded on the student's behalf. */
export async function withdrawStudentConsentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission(PERM);
    const id = z.guid().parse(fd.get("id"));
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("consent_records")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("id", id)
      .is("profile_id", null)
      .is("withdrawn_at", null)
      .select("id");
    if (error) return failed(error);
    if (!data?.length) return { ok: false, error: "This consent was given in the app — only the person who gave it can withdraw it." };
    refresh();
    return { ok: true, message: "Withdrawal recorded." };
  } catch (e) {
    return failed(e);
  }
}

/**
 * PDPA erasure request: anonymises an archived student now (super admin).
 * Keeps lesson, package and payment history as "Former student".
 */
export async function eraseStudentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await requirePermission("users.manage");
    const id = z.guid().parse(fd.get("student_id"));
    const supabase = await createClient();
    const { error } = await supabase.rpc("anonymise_student", { p_student_id: id });
    if (error) return failed(error);
    kickOutbox({ files: true });
    refresh();
    return { ok: true, message: "The student's personal data was erased." };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}
