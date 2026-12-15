import type { NextConfig } from "next";

// Supabase project origin (API, storage, realtime). Only scheme + host.
const supabase = (() => {
  try {
    return new URL((process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim()).origin;
  } catch {
    return "";
  }
})();
const supabaseWs = supabase.replace(/^http/, "ws");
const dev = process.env.NODE_ENV !== "production";

// Content Security Policy: scripts, frames and connections only from this
// app and the academy's Supabase project. Next.js needs inline scripts for
// its page data; dev mode also needs eval for fast refresh.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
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
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

// Another academy (NEXT_PUBLIC_BRAND, see src/lib/brand.ts) serves its own
// icons and manifest from public/brands/<brand>/ at the usual addresses.
const brand = process.env.NEXT_PUBLIC_BRAND === "riise" ? "riise" : null;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // AI swing drafts send about ten still frames (JPEG) in one server action.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async rewrites() {
    if (!brand) return [];
    return {
      beforeFiles: [
        { source: "/icons/:file", destination: `/brands/${brand}/:file` },
        { source: "/manifest.webmanifest", destination: `/brands/${brand}/manifest.webmanifest` },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // The service worker must always be checked for updates.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
};

export default nextConfig;
