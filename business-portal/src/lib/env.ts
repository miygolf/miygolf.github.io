// Public configuration (safe in the browser). Secrets live in server-only files.
const clean = (v: string | undefined) => (v ?? "").trim();

/** Only the scheme + host: a stray "/rest/v1/" in the variable would break every call. */
function origin(v: string) {
  try { return new URL(v).origin; } catch { return ""; }
}

export const SUPABASE_URL = origin(clean(process.env.NEXT_PUBLIC_SUPABASE_URL));
export const SUPABASE_PUBLISHABLE_KEY = clean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
export const SITE_URL = origin(clean(process.env.NEXT_PUBLIC_SITE_URL)) || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
export const APP_NAME = "Business Portal";
export const BUCKET = "business-files";
