// Demo mode: a separate copy of the app (its own Supabase project) filled with
// example data by supabase/demo/data.sql, for people trying the system.
// Turned on with NEXT_PUBLIC_DEMO_MODE=true on that deployment only.
// The live academy never sets it; there the accounts below do not exist.
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

/** One password for every demo account (supabase/demo/data.sql sets it). Public on purpose. */
export const DEMO_PASSWORD = "NusaDemo2026";

export const DEMO_ACCOUNTS = [
  { role: "Super Admin", name: "Ain Zulkifli", email: "admin@demo.nusagolf.com", sees: "Everything: setup, money, users and permissions" },
  { role: "Manager", name: "Mira Hassan", email: "manager@demo.nusagolf.com", sees: "Day-to-day running, within the permissions the admin gives" },
  { role: "Coach", name: "Aiman Rashid", email: "coach@demo.nusagolf.com", sees: "Their lessons, students, notes and earnings" },
  { role: "Student", name: "Sara Lim", email: "student@demo.nusagolf.com", sees: "Booking, packages, progress and practice" },
  { role: "Parent", name: "Nurul Huda", email: "parent@demo.nusagolf.com", sees: "Two juniors: booking, paying and progress" },
] as const;

/** Shown when someone tries something the demo keeps switched off. */
export const DEMO_OFF = "This is turned off in the demo, so the demo accounts keep working for everyone. It works in the real app.";
