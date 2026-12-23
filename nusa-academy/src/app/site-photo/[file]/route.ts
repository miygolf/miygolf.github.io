import { createAdminClient } from "@/lib/supabase/admin";

/** The home page's picture. The file bucket is private: only the picture in use is handed out. Every upload has a new name, so it can be kept for long. */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const missing = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!/^[A-Za-z0-9_-]{1,60}\.jpg$/.test(file)) return missing();
  const db = createAdminClient();
  if (!db) return missing();
  const { data } = await db.from("website_content").select("value").eq("key", "home_photo").maybeSingle();
  if (data?.value !== `home/${file}`) return missing();
  const { data: blob } = await db.storage.from("website").download(`home/${file}`);
  if (!blob) return missing();
  return new Response(blob.stream(), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=86400, s-maxage=86400" } });
}
