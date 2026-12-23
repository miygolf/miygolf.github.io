import { createAdminClient } from "@/lib/supabase/admin";

/**
 * A coach's photo for the public website. The file bucket is private: this
 * answers only while the coach is active and shown on the website.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const missing = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return missing();
  const db = createAdminClient();
  if (!db) return missing();
  const { data: coach } = await db.from("coaches").select("photo_path").eq("id", id).eq("is_active", true).eq("show_on_website", true).maybeSingle();
  if (!coach?.photo_path) return missing();
  const { data: file } = await db.storage.from("coach-photos").download(coach.photo_path);
  if (!file) return missing();
  const type = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[coach.photo_path.split(".").pop() as string] ?? "image/jpeg";
  return new Response(file.stream(), { headers: { "content-type": type, "cache-control": "public, max-age=300, s-maxage=300" } });
}
