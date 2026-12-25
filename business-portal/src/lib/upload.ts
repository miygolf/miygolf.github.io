"use client";
import { createClient } from "@/lib/supabase/client";
import { BUCKET } from "@/lib/env";

export type UploadType = "receipt" | "supplier_invoice" | "product_photo" | "item_photo" | "logo" | "asset" | "statement";
export type Uploaded = { path: string; name: string; type: string; size: number; preview?: string };

/** Photos become JPEG at most 1600 px wide or high: quick to send and small to keep for years. */
export async function shrink(file: Blob, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("image"))), "image/jpeg", 0.82));
}

export async function uploadFile(file: File | (Blob & { name?: string }), type: UploadType): Promise<Uploaded | { error: string }> {
  try {
    const pdf = file.type === "application/pdf";
    if (!pdf && !file.type.startsWith("image/")) return { error: "Choose a photo or a PDF." };
    let body: Blob = file;
    if (!pdf) { try { body = await shrink(file, type === "logo" ? 600 : 1600); } catch { return { error: "This picture could not be read. Take it again or choose a JPG or PNG." }; } }
    if (body.size > 10 * 1024 * 1024) return { error: "The file is larger than 10 MB." };
    const biz = document.querySelector<HTMLElement>("[data-biz]")?.dataset.biz;
    if (!biz) return { error: "Sign in again to add files." };
    const path = `${biz}/${type}/${crypto.randomUUID()}.${pdf ? "pdf" : "jpg"}`;
    const { error } = await createClient().storage.from(BUCKET).upload(path, body, { contentType: pdf ? "application/pdf" : "image/jpeg", upsert: false });
    if (error) return { error: "Upload failed. Check your connection and try again." };
    return { path, name: file.name ?? "photo", type: pdf ? "application/pdf" : "image/jpeg", size: body.size, preview: pdf ? undefined : URL.createObjectURL(body) };
  } catch {
    return { error: "Upload failed. Check your connection and try again." };
  }
}
