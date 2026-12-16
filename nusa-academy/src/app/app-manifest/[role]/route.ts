import { appFullName, appIcon, appShortName, isAppRole } from "@/lib/pwa-apps";
import { BRAND } from "@/lib/brand";

/**
 * Web app manifest for the Student, Coach and Parent apps (public, like
 * /manifest.webmanifest). Each role has its own `id`, so a phone treats them as
 * three different apps; they all start on that role's own home page.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  if (!isAppRole(role)) return new Response("Not found", { status: 404 });

  const manifest = {
    name: appFullName(role),
    short_name: appShortName(role),
    description: `${BRAND.defaultName} — ${role} app`,
    id: `/${role}`,
    start_url: `/${role}?source=app`,
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: BRAND.backgroundColor,
    theme_color: BRAND.themeColor,
    categories: ["sports", "education"],
    icons: [
      { src: appIcon(role, "icon-192"), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: appIcon(role, "icon-512"), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: appIcon(role, "maskable-512"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
