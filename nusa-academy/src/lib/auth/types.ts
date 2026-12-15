export type RoleKey = "super_admin" | "owner" | "manager" | "coach" | "student" | "parent";

export interface Access {
  user_id: string;
  full_name: string;
  email: string | null;
  status: "active" | "invited" | "suspended" | "archived";
  roles: RoleKey[];
  permissions: string[];
  coach_id: string | null;
  parent_id: string | null;
  student_id: string | null;
  has_pdpa_consent: boolean;
}
