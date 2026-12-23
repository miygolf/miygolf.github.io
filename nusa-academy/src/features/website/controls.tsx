"use client";
import { Camera, X } from "lucide-react";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button, Spinner } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setCoachPhotoAction, setHomePhotoAction, setWebsiteVisibilityAction } from "./actions";

export function VisibilitySwitch({ kind, id, name, shown }: { kind: "coaches" | "programmes" | "packages" | "locations"; id: string; name: string; shown: boolean }) {
  const [on, setOn] = useOptimistic(shown);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`Show ${name} on the website`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            setOn(!on);
            const r = await setWebsiteVisibilityAction(kind, id, !on);
            if (!r.ok) setError(r.error ?? "That did not save. Please try again.");
          })
        }
        className="grid h-11 w-14 place-items-center rounded-xl disabled:opacity-60"
      >
        <span className={cn("relative h-6 w-11 rounded-full border transition-colors", on ? "border-ink bg-ink" : "border-silver bg-silver")}>
          <span className={cn("absolute left-0 top-0.5 h-[1.125rem] w-[1.125rem] rounded-full bg-white shadow transition-transform", on ? "translate-x-[1.3rem]" : "translate-x-0.5")} />
        </span>
      </button>
      {error && <p role="alert" className="max-w-40 text-right text-xs text-danger">{error}</p>}
    </div>
  );
}

/** Cuts the picture to the website's shape and shrinks it; drawing it again also drops where and when it was taken. */
async function toJpeg(file: File, W: number, H: number, top: number): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.max(W / img.width, H / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, (W - w) / 2, (H - h) * top, w, h);
  img.close();
  // Grass and leaves make large files: a little less quality until it fits.
  for (const q of [0.86, 0.76, 0.64, 0.5]) {
    const b = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", q));
    if (b && b.size <= 850_000) return b;
  }
  throw new Error("too large");
}

export function CoachPhotoPicker({ coachId, name, src }: { coachId: string; name: string; src: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const save = (file: File | null) =>
    start(async () => {
      setError(null);
      const fd = new FormData();
      fd.set("coach_id", coachId);
      if (file) {
        try {
          // Faces are usually in the upper part, so a tall picture loses more from the bottom.
          fd.set("photo", new File([await toJpeg(file, 800, 1000, 0.25)], "photo.jpg", { type: "image/jpeg" }));
        } catch {
          setError("This phone could not read that picture. Try a JPG or PNG.");
          return;
        }
      }
      const r = await setCoachPhotoAction(fd);
      if (!r.ok) setError(r.error ?? "The photo did not save. Please try again.");
    });

  return (
    <div className="w-20 shrink-0">
      <div className="relative">
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={pending}
          aria-label={src ? `Change the photo of ${name}` : `Add a photo of ${name}`}
          className="group relative block aspect-[4/5] w-20 overflow-hidden rounded-xl border border-mist bg-paper"
        >
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed address of a private file
            <img src={src} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="grid h-full place-items-center pb-6">
              <Avatar name={name} />
            </span>
          )}
          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-ink/80 py-1 text-[0.7rem] font-medium text-white">
            {pending ? <Spinner className="h-3 w-3" /> : <Camera className="h-3 w-3" aria-hidden="true" />}
            {pending ? "Saving" : src ? "Change" : "Photo"}
          </span>
        </button>
        {src && !pending && (
          <button
            type="button"
            onClick={() => save(null)}
            aria-label={`Remove the photo of ${name}`}
            className="absolute -right-2.5 -top-2.5 grid h-7 w-7 place-items-center rounded-full border border-mist bg-white text-slate shadow-sm hover:text-danger"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid={`photo-${coachId}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) save(f);
        }}
      />
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

/** The picture at the top of the home page; without one, the drawing of a driving range shows. */
export function HomePhotoPicker({ src }: { src: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (file: File | null) =>
    start(async () => {
      setError(null);
      const fd = new FormData();
      if (file) {
        try {
          fd.set("photo", new File([await toJpeg(file, 1600, 1200, 0.5)], "photo.jpg", { type: "image/jpeg" }));
        } catch {
          setError("This phone could not read that picture. Try a JPG or PNG.");
          return;
        }
      }
      const r = await setHomePhotoAction(fd);
      if (!r.ok) setError(r.error ?? "The photo did not save. Please try again.");
    });
  return (
    <div>
      {src && (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed address of a private file
        <img src={src} alt="The picture on the home page now" className="mb-4 aspect-[4/3] w-full max-w-sm rounded-xl border border-mist object-cover" />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" loading={pending} onClick={() => input.current?.click()}>
          {!pending && <Camera className="h-4 w-4" aria-hidden="true" />}
          {pending ? "Saving" : src ? "Change the photo" : "Add a photo"}
        </Button>
        {src && !pending && <Button type="button" variant="ghost" onClick={() => save(null)}>Remove the photo</Button>}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="home-photo"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) save(f);
        }}
      />
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
