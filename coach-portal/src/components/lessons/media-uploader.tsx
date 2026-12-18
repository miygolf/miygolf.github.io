"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { prepareUpload, registerMedia } from "@/lib/lessons/actions";
import { ACCEPT, claimedType, maxBytesFor, VIEW_LABELS, type ViewLabel } from "@/lib/lessons/media";
import { useHydrated } from "@/lib/use-hydrated";

/** PUT with progress (fetch cannot report upload progress). Resolves to the HTTP status. */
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

export function MediaUploader({ lessonId }: { lessonId: string }) {
  const hydrated = useHydrated();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [view, setView] = useState<ViewLabel>("front");
  const [caption, setCaption] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null;

  function choose(f: File | null) {
    setError(null);
    if (f) {
      const t = claimedType(f.type);
      if (!t) { setError("Use an MP4, MOV, WebM, JPEG, PNG or WebP file."); setFile(null); return; }
      if (f.size > maxBytesFor(t.kind)) { setError(t.kind === "video" ? "Videos can be up to 500 MB." : "Photos can be up to 25 MB."); setFile(null); return; }
    }
    setFile(f);
  }

  async function upload() {
    if (!file) return;
    setError(null); setProgress(0);
    try {
      const prep = await prepareUpload({ lessonId, mime: file.type, size: file.size });
      if (!prep.ok || !prep.data) { setError(prep.ok ? "Could not start the upload." : prep.error); return; }
      const status = await putFile(prep.data.signedUrl, file, setProgress);
      if (status < 200 || status >= 300) { setError("The upload was refused. Check the file type and size, then try again."); return; }
      setProgress(100);
      const done = await registerMedia({ lessonId, fileName: prep.data.fileName, view, caption });
      if (!done.ok) { setError(done.error); return; }
      toast.success(done.message);
      setFile(null); setCaption(""); if (input.current) input.current.value = "";
      router.refresh();
    } catch {
      setError("The upload was interrupted. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border bg-background p-4">
      <p className="font-medium">Add a photo or video</p>
      {error && <Alert variant="error">{error}</Alert>}
      <Field id="media-file" label="File" hint="MP4, MOV or WebM video up to 500 MB; JPEG, PNG or WebP photo up to 25 MB.">
        <input id="media-file" ref={input} type="file" accept={ACCEPT} disabled={busy || !hydrated} onChange={(e) => choose(e.target.files?.[0] ?? null)}
          className="block w-full text-sm file:mr-3 file:h-11 file:rounded-lg file:border-0 file:bg-secondary file:px-4 file:text-sm file:font-semibold file:text-secondary-foreground" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="media-view" label="Angle"><Select id="media-view" value={view} onChange={(e) => setView(e.target.value as ViewLabel)} disabled={busy}>{Object.entries(VIEW_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field id="media-caption" label="Caption (optional)"><Input id="media-caption" maxLength={300} value={caption} onChange={(e) => setCaption(e.target.value)} disabled={busy} placeholder="e.g. 7-iron, top of backswing" /></Field>
      </div>
      {busy && (
        <div role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress" className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
      <Button type="button" size="sm" loading={busy} disabled={!file || !hydrated} onClick={upload}>{busy ? `Uploading ${progress}%` : "Upload"}</Button>
      <p className="text-xs text-muted-foreground">Files are stored privately. Clients can only see them after you publish the lesson report.</p>
    </div>
  );
}
