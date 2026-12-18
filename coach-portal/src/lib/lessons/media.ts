// Swing media rules. The browser-supplied type and file name can be faked, so the server reads the
// first bytes of the uploaded object and decides what it really is.
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024; // matches the swing-media bucket limit
export const PHOTO_MAX_BYTES = 25 * 1024 * 1024;

export type MediaType = { mime: "video/mp4" | "video/quicktime" | "video/webm" | "image/jpeg" | "image/png" | "image/webp"; kind: "video" | "photo"; ext: "mp4" | "mov" | "webm" | "jpg" | "png" | "webp" };

/** File extensions we accept at the picker (a hint only; the bytes decide). */
export const ACCEPT = "video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp,.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp";

const EXT_OF: Record<MediaType["mime"], MediaType["ext"]> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const maxBytesFor = (kind: MediaType["kind"]) => (kind === "video" ? VIDEO_MAX_BYTES : PHOTO_MAX_BYTES);
export const isStoredName = (name: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|mov|webm|jpg|png|webp)$/.test(name);

/** What a browser file object claims to be -> the type we would store, or null when unsupported. */
export function claimedType(mime: string): MediaType | null {
  const m = mime.toLowerCase() as MediaType["mime"];
  if (!(m in EXT_OF)) return null;
  return { mime: m, ext: EXT_OF[m], kind: m.startsWith("video/") ? "video" : "photo" };
}

export function detectMediaType(b: Uint8Array): MediaType | null {
  const ascii = (from: number, len: number) => String.fromCharCode(...b.slice(from, from + len));
  const make = (mime: MediaType["mime"]): MediaType => ({ mime, ext: EXT_OF[mime], kind: mime.startsWith("video/") ? "video" : "photo" });
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return make("image/jpeg");
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return make("image/png");
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return make("image/webp");
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return make("video/webm");
  if (b.length >= 12 && ascii(4, 4) === "ftyp") {
    const brand = ascii(8, 4);
    if (["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heim", "heis"].includes(brand)) return null; // HEIC photos do not display in most browsers
    return make(brand === "qt  " ? "video/quicktime" : "video/mp4");
  }
  return null;
}

export const VIEW_LABELS = { front: "Face-on", down_the_line: "Down the line", other: "Other" } as const;
export type ViewLabel = keyof typeof VIEW_LABELS;
