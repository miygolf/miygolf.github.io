import { NextResponse, type NextRequest } from "next/server";
import { SITE_URL } from "@/lib/env";
import { updateSession } from "@/lib/supabase/proxy";

// The academy's own address (NEXT_PUBLIC_SITE_URL, e.g. https://www.nusagolf.com).
const canonical = (() => {
  try {
    return new URL(SITE_URL);
  } catch {
    return null;
  }
})();

export async function proxy(request: NextRequest) {
  // In production, the Vercel addresses (*.vercel.app) send people to the
  // academy's own domain, so old links and installed apps land there too.
  // API routes (the daily job) are left alone.
  const host = request.headers.get("host") ?? "";
  const { pathname, search } = request.nextUrl;
  if (
    process.env.VERCEL_ENV === "production" &&
    canonical &&
    host !== canonical.host &&
    host.endsWith(".vercel.app") &&
    !pathname.startsWith("/api/")
  ) {
    return NextResponse.redirect(new URL(pathname + search, canonical.origin), 308);
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    // Everything except static files, images, PWA assets and the user manuals (PDF).
    "/((?!_next/static|_next/image|favicon.ico|icons/|role-icons/|brands/|manual/|manifest.webmanifest|app-manifest/|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt)$).*)",
  ],
};
