import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/env";

// Latency check: which Vercel region runs the app's functions, and how long a trip
// to the database takes from there. It reads no data: the query is one the database
// refuses for a signed-out visitor, so each sample is one full round trip to Postgres.
export const dynamic = "force-dynamic";

async function timed(url: string) {
  const t = performance.now();
  try {
    const r = await fetch(url, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY }, cache: "no-store" });
    await r.arrayBuffer();
  } catch {
    return null;
  }
  return Math.round(performance.now() - t);
}

export async function GET() {
  const db: (number | null)[] = [];
  for (let i = 0; i < 3; i++) db.push(SUPABASE_URL ? await timed(`${SUPABASE_URL}/rest/v1/system_settings?select=key&limit=1`) : null);
  return Response.json(
    { region: process.env.VERCEL_REGION ?? "local", database_round_trip_ms: db },
    { headers: { "cache-control": "no-store" } },
  );
}
