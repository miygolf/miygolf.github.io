// Checks the environment variables before a deploy. Exit code 1 when something that would break or
// weaken production is wrong. Never prints a secret value.
//   node scripts/check-env.mjs                 (uses the current environment)
//   node --env-file=.env.local scripts/check-env.mjs
//   node scripts/check-env.mjs --production    (stricter: https required)
import { pathToFileURL } from "node:url";

function jwtRole(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try { return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).role ?? null; } catch { return null; }
}

/** @param {Record<string, string | undefined>} env @param {{ production?: boolean }} [opts] */
export function checkEnv(env, { production = false } = {}) {
  const errors = [], warnings = [];
  const get = (k) => (env[k] ?? "").trim();

  for (const name of Object.keys(env)) {
    if (/^NEXT_PUBLIC_.*(SECRET|SERVICE|PRIVATE|PASSWORD)/i.test(name)) errors.push(`${name}: a NEXT_PUBLIC_ variable is sent to every browser. Rename it without the prefix.`);
  }

  const url = get("NEXT_PUBLIC_SUPABASE_URL");
  if (!url) errors.push("NEXT_PUBLIC_SUPABASE_URL is missing.");
  else {
    try {
      const u = new URL(url);
      if (u.pathname !== "/" || u.search || u.hash) errors.push("NEXT_PUBLIC_SUPABASE_URL must be the bare address (https://xxxx.supabase.co), without /rest/v1/ or any path.");
      if (production && u.protocol !== "https:") errors.push("NEXT_PUBLIC_SUPABASE_URL must use https in production.");
    } catch { errors.push("NEXT_PUBLIC_SUPABASE_URL is not a valid URL."); }
  }

  const pub = get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  const secret = get("SUPABASE_SECRET_KEY") || get("SUPABASE_SERVICE_ROLE_KEY");
  if (!pub) errors.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing.");
  else if (pub.startsWith("sb_secret_") || jwtRole(pub) === "service_role") errors.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a SECRET key. Use the publishable (anon) key here and rotate the secret key now.");
  if (!secret) (production ? errors : warnings).push("SUPABASE_SECRET_KEY is missing: creating client accounts and the shared rate limiter will not work.");
  else if (secret === pub || secret.startsWith("sb_publishable_") || jwtRole(secret) === "anon") errors.push("SUPABASE_SECRET_KEY must be the secret (service role) key, not the publishable key.");

  const site = get("NEXT_PUBLIC_SITE_URL");
  if (!site) (production ? errors : warnings).push("NEXT_PUBLIC_SITE_URL is missing: e-mail links would point to localhost.");
  else {
    try {
      const u = new URL(site);
      if (u.pathname !== "/") errors.push("NEXT_PUBLIC_SITE_URL must not have a path or trailing slash.");
      if (production && (u.protocol !== "https:" || /^(localhost|127\.|0\.0\.0\.0)/.test(u.hostname))) errors.push("NEXT_PUBLIC_SITE_URL must be the public https address in production.");
    } catch { errors.push("NEXT_PUBLIC_SITE_URL is not a valid URL."); }
  }

  const cron = get("CRON_SECRET");
  if (!cron) warnings.push("CRON_SECRET is not set: the daily clean-up of abandoned uploads is disabled.");
  else if (cron.length < 16) errors.push("CRON_SECRET is too short (use at least 16 random characters).");

  const tz = get("NEXT_PUBLIC_APP_TIMEZONE");
  if (tz) { try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { errors.push(`NEXT_PUBLIC_APP_TIMEZONE "${tz}" is not a valid time zone.`); } }

  return { errors, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const production = process.argv.includes("--production") || process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  const { errors, warnings } = checkEnv(process.env, { production });
  for (const w of warnings) console.log(`warning  ${w}`);
  for (const e of errors) console.log(`ERROR    ${e}`);
  console.log(errors.length ? `\n${errors.length} problem(s) found.` : `\nEnvironment looks fine${production ? " for production" : ""}.`);
  process.exit(errors.length ? 1 : 0);
}
