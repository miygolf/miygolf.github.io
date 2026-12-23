import { NextResponse, type NextRequest } from "next/server";
import { signupNext } from "@/lib/auth/signup-next";
import { createClient } from "@/lib/supabase/server";

/** PKCE callback for email confirmation, magic links and password reset. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const nextParam = searchParams.get("next");
  const asked = nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : null;

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // A password-reset link that lost its "next" (fallback to the Site URL) still
      // opens the reset form: the session's sign-in method says it came from recovery.
      const next = asked ?? (cameFromRecovery(data.session?.access_token) ? "/reset-password" : (signupNext(data.user) ?? "/"));
      return NextResponse.redirect(`${origin}${next}`);
    }
  }
  if (!code && !searchParams.get("error")) {
    // Implicit-flow link: the session is in the #fragment, which the browser keeps
    // across this redirect. The finish page reads it in the browser.
    const finish = new URL("/auth/finish", origin);
    if (asked) finish.searchParams.set("next", asked);
    return NextResponse.redirect(finish);
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}

function cameFromRecovery(accessToken: string | undefined): boolean {
  if (!accessToken) return false;
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8"));
    const amr: unknown[] = Array.isArray(payload.amr) ? payload.amr : [];
    return amr.some((m) => (typeof m === "string" ? m : (m as { method?: string })?.method) === "recovery");
  } catch {
    return false;
  }
}
