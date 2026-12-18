// Row shapes for the queries the screens make (hand-written; generate from the live schema later).
export interface ClientRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  status: "pending" | "active" | "rejected" | "suspended";
  experience_level: "beginner" | "intermediate" | "advanced" | "competitive" | null;
  handicap: number | null;
  goals: string | null;
  avatar_path: string | null;
  created_at: string;
  approved_at: string | null;
}
