import { describe, expect, it } from "vitest";
import { claimedType, detectMediaType, isStoredName, maxBytesFor, PHOTO_MAX_BYTES, VIDEO_MAX_BYTES } from "@/lib/lessons/media";
import { newLessonSchema, prepareUploadSchema, registerMediaSchema, reportSchema } from "@/lib/lessons/schemas";

const U = "3b9e1f0a-5c1d-4f6e-9a7b-2d8c4e6f1a02";
const bytes = (...n: number[]) => new Uint8Array(n);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const ftyp = (brand: string) => new Uint8Array([0, 0, 0, 0x20, ...ascii("ftyp"), ...ascii(brand), 0, 0, 0, 0]);

describe("detectMediaType (reads real bytes, not the claimed type)", () => {
  it("recognises JPEG, PNG, WebP, WebM, MP4 and MOV", () => {
    expect(detectMediaType(bytes(0xff, 0xd8, 0xff, 0xe0))?.mime).toBe("image/jpeg");
    expect(detectMediaType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.mime).toBe("image/png");
    expect(detectMediaType(new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP")]))?.mime).toBe("image/webp");
    expect(detectMediaType(bytes(0x1a, 0x45, 0xdf, 0xa3, 0))?.mime).toBe("video/webm");
    expect(detectMediaType(ftyp("isom"))).toMatchObject({ mime: "video/mp4", kind: "video", ext: "mp4" });
    expect(detectMediaType(ftyp("qt  "))).toMatchObject({ mime: "video/quicktime", ext: "mov" });
  });
  it("rejects HEIC, scripts, HTML, PDFs and too-short input", () => {
    expect(detectMediaType(ftyp("heic"))).toBeNull();
    expect(detectMediaType(new Uint8Array(ascii("<html><script>alert(1)</script>")))).toBeNull();
    expect(detectMediaType(new Uint8Array(ascii("%PDF-1.7 ....")))).toBeNull();
    expect(detectMediaType(bytes(0xff, 0xd8))).toBeNull();
    expect(detectMediaType(new Uint8Array())).toBeNull();
  });
  it("RIFF that is not WebP (for example WAV) is rejected", () => {
    expect(detectMediaType(new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE")]))).toBeNull();
  });
});

describe("claimed type and limits", () => {
  it("accepts only supported types", () => {
    expect(claimedType("video/mp4")?.kind).toBe("video");
    expect(claimedType("IMAGE/JPEG")?.ext).toBe("jpg");
    for (const bad of ["image/heic", "image/svg+xml", "text/html", "application/pdf", ""]) expect(claimedType(bad)).toBeNull();
  });
  it("videos up to 500 MB, photos up to 25 MB", () => {
    expect(maxBytesFor("video")).toBe(VIDEO_MAX_BYTES);
    expect(maxBytesFor("photo")).toBe(PHOTO_MAX_BYTES);
  });
  it("only server-generated file names are accepted", () => {
    expect(isStoredName(`${U}.mp4`)).toBe(true);
    for (const bad of ["../x.mp4", `${U}.exe`, "a/b.mp4", `${U}.mp4/../../x`, "swing.mp4"]) expect(isStoredName(bad)).toBe(false);
  });
});

describe("prepare upload", () => {
  it("checks type and size per kind", () => {
    expect(prepareUploadSchema.safeParse({ lessonId: U, mime: "video/mp4", size: VIDEO_MAX_BYTES }).success).toBe(true);
    expect(prepareUploadSchema.safeParse({ lessonId: U, mime: "video/mp4", size: VIDEO_MAX_BYTES + 1 }).success).toBe(false);
    expect(prepareUploadSchema.safeParse({ lessonId: U, mime: "image/png", size: PHOTO_MAX_BYTES + 1 }).success).toBe(false);
    expect(prepareUploadSchema.safeParse({ lessonId: U, mime: "image/heic", size: 100 }).success).toBe(false);
    expect(prepareUploadSchema.safeParse({ lessonId: U, mime: "video/mp4", size: 0 }).success).toBe(false);
    expect(prepareUploadSchema.safeParse({ lessonId: "x", mime: "video/mp4", size: 10 }).success).toBe(false);
  });
  it("register needs a known view label", () => {
    expect(registerMediaSchema.safeParse({ lessonId: U, fileName: "a", view: "front" }).success).toBe(true);
    expect(registerMediaSchema.safeParse({ lessonId: U, fileName: "a", view: "back" }).success).toBe(false);
    expect(registerMediaSchema.safeParse({ lessonId: U, fileName: "a", view: "other", caption: "x".repeat(301) }).success).toBe(false);
  });
});

describe("report and new lesson input", () => {
  it("empty fields become null and long text is refused", () => {
    expect(reportSchema.parse({ lessonId: U, strengths: "  " }).strengths).toBeNull();
    expect(reportSchema.parse({ lessonId: U, strengths: " Good tempo " }).strengths).toBe("Good tempo");
    expect(reportSchema.safeParse({ lessonId: U, technicalObservations: "x".repeat(5001) }).success).toBe(false);
    expect(reportSchema.safeParse({ lessonId: "nope" }).success).toBe(false);
  });
  it("new lesson needs a real date, time and duration", () => {
    const ok = { clientId: U, date: "2026-12-18", time: "09:30", durationMinutes: "60" };
    expect(newLessonSchema.parse(ok).durationMinutes).toBe(60);
    for (const bad of [{ date: "2026-02-30" }, { time: "25:00" }, { durationMinutes: "0" }, { durationMinutes: "601" }, { locationId: "x" }])
      expect(newLessonSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
  });
});
