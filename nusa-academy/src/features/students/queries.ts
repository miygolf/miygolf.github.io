import "server-only";
import { createClient } from "@/lib/supabase/server";

export const PAGE_SIZE = 25;

export interface StudentFilters {
  q?: string;
  status?: string;
  location?: string;
  type?: string;
  page?: string;
}

export interface StudentListRow {
  id: string;
  first_name: string;
  last_name: string;
  date_of_birth: string | null;
  is_junior: boolean;
  experience_level: string;
  status: string;
  created_at: string;
  profile_id: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  locations: { name: string } | null;
  profiles: { email: string | null; phone: string | null } | null;
  student_coaches: { is_primary: boolean; coaches: { display_name: string } | null }[];
}

/** PostgREST filter strings must not contain these characters. */
const clean = (s: string) => s.replace(/[,()*%\\"']/g, " ").trim().slice(0, 60);

export async function listStudents(f: StudentFilters) {
  const supabase = await createClient();
  const page = Math.max(1, Number(f.page) || 1);
  let query = supabase
    .from("students")
    .select(
      "id, first_name, last_name, date_of_birth, is_junior, experience_level, status, created_at, profile_id, contact_email, contact_phone, locations(name), profiles!students_profile_id_fkey(email, phone), student_coaches(is_primary, coaches(display_name))",
      { count: "exact" },
    )
    .order("first_name")
    .order("last_name")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (f.status && ["prospect", "active", "inactive", "archived"].includes(f.status)) query = query.eq("status", f.status);
  else if (f.status !== "all") query = query.neq("status", "archived");
  if (f.type === "junior") query = query.eq("is_junior", true);
  if (f.type === "adult") query = query.eq("is_junior", false);
  if (f.location && /^[0-9a-f-]{36}$/i.test(f.location)) query = query.eq("home_location_id", f.location);
  const q = f.q ? clean(f.q) : "";
  if (q) {
    const words = q.split(/\s+/).filter(Boolean);
    const parts = [`first_name.ilike.*${q}*`, `last_name.ilike.*${q}*`, `contact_email.ilike.*${q}*`];
    if (words.length >= 2) parts.push(`and(first_name.ilike.*${words[0]}*,last_name.ilike.*${words.slice(1).join(" ")}*)`);
    query = query.or(parts.join(","));
  }
  const { data, error, count } = await query;
  return { rows: (data ?? []) as unknown as StudentListRow[], count: count ?? 0, page, error: error?.message ?? null };
}

export interface StudentRow {
  id: string;
  profile_id: string | null;
  first_name: string;
  last_name: string;
  date_of_birth: string | null;
  gender: string | null;
  is_junior: boolean;
  experience_level: string;
  handicap: number | null;
  goals: string | null;
  learning_preferences: string | null;
  medical_notes: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  home_location_id: string | null;
  status: string;
  archived_at: string | null;
  anonymised_at: string | null;
  created_at: string;
}

export async function getStudent(id: string) {
  const supabase = await createClient();
  const { data: s, error } = await supabase
    .from("students")
    .select("*, profiles!students_profile_id_fkey(email, phone, full_name, status)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the student: ${error.message}`);
  if (!s) return null;
  const student = s as unknown as StudentRow & { profiles: { email: string | null; phone: string | null; full_name: string; status: string } | null };
  const consentFilter = student.profile_id ? `student_id.eq.${id},profile_id.eq.${student.profile_id}` : `student_id.eq.${id}`;
  const [guardians, coaches, consents] = await Promise.all([
    supabase
      .from("parent_students")
      .select("parent_id, relationship, can_book, is_primary_contact, parents(profiles(full_name, email, phone))")
      .eq("student_id", id),
    supabase.from("student_coaches").select("coach_id, is_primary, coaches(display_name, is_active)").eq("student_id", id),
    supabase
      .from("consent_records")
      .select("id, consent_type, policy_version, granted_at, withdrawn_at, consent_method, given_by_name, profile_id, student_id")
      .or(consentFilter)
      .order("granted_at", { ascending: false }),
  ]);
  return {
    student,
    guardians: (guardians.data ?? []) as unknown as {
      parent_id: string; relationship: string; can_book: boolean; is_primary_contact: boolean;
      parents: { profiles: { full_name: string; email: string | null; phone: string | null } | null } | null;
    }[],
    coaches: (coaches.data ?? []) as unknown as { coach_id: string; is_primary: boolean; coaches: { display_name: string; is_active: boolean } | null }[],
    consents: (consents.data ?? []) as {
      id: string; consent_type: string; policy_version: string; granted_at: string; withdrawn_at: string | null;
      consent_method: string; given_by_name: string | null; profile_id: string | null; student_id: string | null;
    }[],
  };
}
