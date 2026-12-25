import type { NextConfig } from "next";
import { checkEnv } from "./scripts/check-env.mjs";

// A Vercel build with missing or mistyped settings would silently ship a broken site (pages pre-rendered as logged-out).
// Fail the build instead. Local builds and tests are not affected.
if (process.env.VERCEL_ENV) {
  const { errors } = checkEnv(process.env, { production: process.env.VERCEL_ENV === "production" });
  if (errors.length) throw new Error(`Deployment settings are wrong:\n - ${errors.join("\n - ")}`);
}

const supabase = (() => {
  try {
    return new URL((process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim()).origin;
  } catch {
    return "";
  }
})();
const supabaseWs = supabase.replace(/^http/, "ws");
const dev = process.env.NODE_ENV !== "production";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase}`.trim(),
  `media-src 'self' blob: ${supabase}`.trim(),
  "font-src 'self' data:",
  `connect-src 'self' ${supabase} ${supabaseWs}`.trim(),
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "2mb" } }, // photos go straight to storage; this leaves room for bank statements
  poweredByHeader: false,
  async headers() {
    const noStore = [{ key: "Cache-Control", value: "private, no-store, max-age=0" }];
    return [
      { source: "/:path*", headers: securityHeaders },
      // Pages that show personal data must never be kept by a browser cache, proxy or CDN.
      { source: "/((?!_next|icons|scanner|drafts|sw.js|manifest).*)", headers: noStore },
      // The service worker file itself must always be re-checked so updates reach people.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] },
      { source: "/icons/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
      // The scanner's own files: large, the same for everyone.
      { source: "/scanner/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
    ];
  },
};

export default nextConfig;
