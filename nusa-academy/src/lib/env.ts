// Public configuration. Values are inlined at build time by Next.js.
// Keep only scheme + host: a URL pasted with a path (e.g. ".../rest/v1/" from the
// Data API page) would send every auth call to a wrong address.
function projectOrigin(raw: string) {
  try {
    return raw ? new URL(raw.trim()).origin : "";
  } catch {
    return "";
  }
}
export const SUPABASE_URL = projectOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
// Address used in email links. On Vercel it falls back to the project's production
// address (a system variable Vercel sets itself), so NEXT_PUBLIC_SITE_URL is optional there.
const vercelHost =
  process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || "";
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || (vercelHost ? `https://${vercelHost}` : "http://localhost:3000")
).replace(/\/$/, "");

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export const ACADEMY_TIMEZONE = "Asia/Kuala_Lumpur";
