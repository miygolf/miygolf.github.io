import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { friendlyError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

// Saves or removes this device's push subscription for the signed-in person.
// Used by the app (turn notifications on/off, sign out) and by the service
// worker when the push service renews the subscription.
export const dynamic = "force-dynamic";

const subscription = z.object({
  endpoint: z.string().url().max(1000).startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(80).max(100), auth: z.string().min(16).max(32) }),
});
const removal = z.object({ endpoint: z.string().max(1000) });

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  return !origin || origin === request.nextUrl.origin;
}

async function signedIn() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims?.sub ? supabase : null;
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const supabase = await signedIn();
  if (!supabase) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const parsed = subscription.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "This phone gave an invalid subscription" }, { status: 400 });
  const { endpoint, keys } = parsed.data;
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: endpoint,
    p_p256dh: keys.p256dh,
    p_auth: keys.auth,
    p_user_agent: request.headers.get("user-agent")?.slice(0, 300) ?? null,
  });
  if (error) return NextResponse.json({ error: friendlyError(error) }, { status: 400 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const supabase = await signedIn();
  if (!supabase) return NextResponse.json({ ok: true });
  const parsed = removal.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  await supabase.rpc("delete_push_subscription", { p_endpoint: parsed.data.endpoint });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
