"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { prepareDrillVideo, registerDrillVideo, removeDrillVideo } from "@/lib/drills/actions";
import { DRILL_VIDEO_ACCEPT, DRILL_VIDEO_MAX_BYTES, DRILL_VIDEO_TYPES } from "@/lib/drills/schemas";
import { useAction } from "@/lib/use-action";
import { useHydrated } from "@/lib/use-hydrated";

function putFile(url: string, file: File, onProgress: (pct: number) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", file.type);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(file);
  });
}

export function DrillVideoUploader({ drillId, hasVideo }: { drillId: string; hasVideo: boolean }) {
  const hydrated = useHydrated();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null;
  const remove = useAction();

  function choose(f: File | null) {
    setError(null);
    if (f) {
      if (!(DRILL_VIDEO_TYPES as readonly string[]).includes(f.type.toLowerCase())) { setError("Use an MP4, MOV or WebM video."); setFile(null); return; }
      if (f.size > DRILL_VIDEO_MAX_BYTES) { setError("Demo videos can be up to 200 MB."); setFile(null); return; }
    }
    setFile(f);
  }

  async function upload() {
    if (!file) return;
    setError(null); setProgress(0);
    try {
      const prep = await prepareDrillVideo({ drillId, mime: file.type, size: file.size });
      if (!prep.ok || !prep.data) { setError(prep.ok ? "Could not start the upload." : prep.error); return; }
      const status = await putFile(prep.data.signedUrl, file, setProgress);
      if (status < 200 || status >= 300) { setError("The upload was refused. Check the file type and size, then try again."); return; }
      setProgress(100);
      const done = await registerDrillVideo({ drillId, fileName: prep.data.fileName });
      if (!done.ok) { setError(done.error); return; }
      toast.success(done.message);
      setFile(null); if (input.current) input.current.value = "";
      router.refresh();
    } catch {
      setError("The upload was interrupted. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border bg-background p-4">
      <p className="font-medium">{hasVideo ? "Replace the demo video" : "Add a demo video"}</p>
      {error && <Alert variant="error">{error}</Alert>}
      <Field id="drill-video" label="Video" hint="MP4, MOV or WebM up to 200 MB. Stored privately; only clients who have this drill can watch it.">
        <input id="drill-video" ref={input} type="file" accept={DRILL_VIDEO_ACCEPT} disabled={busy || !hydrated} onChange={(e) => choose(e.target.files?.[0] ?? null)}
          className="block w-full text-sm file:mr-3 file:h-11 file:rounded-lg file:border-0 file:bg-secondary file:px-4 file:text-sm file:font-semibold file:text-secondary-foreground" />
      </Field>
      {busy && (
        <div role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress" className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" loading={busy} disabled={!file || !hydrated} onClick={upload}>{busy ? `Uploading ${progress}%` : "Upload"}</Button>
        {hasVideo && (
          <ConfirmDialog
            trigger={<Button type="button" size="sm" variant="ghost" disabled={busy || remove.pending || !remove.ready}><Trash2 aria-hidden /> Remove video</Button>}
            title="Remove the demo video?" description="Clients will no longer see it. The drill itself is kept." confirmLabel="Remove" destructive pending={remove.pending}
            onConfirm={() => remove.run(() => removeDrillVideo({ id: drillId }))}
          />
        )}
      </div>
    </div>
  );
}
