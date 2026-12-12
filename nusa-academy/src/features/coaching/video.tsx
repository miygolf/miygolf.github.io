"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Play, Trash2, Upload as UploadIcon, Video } from "lucide-react";
import { Upload } from "tus-js-client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { friendlyError } from "@/lib/errors";
import { SUPABASE_URL } from "@/lib/env";
import { createClient } from "@/lib/supabase/client";
import { CAMERA_ANGLES, VIDEO_BUCKET, VIDEO_TYPES } from "./constants";

const CHUNK = 6 * 1024 * 1024; // Supabase resumable uploads use 6 MB chunks.
const EXT_TYPE: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", qt: "video/quicktime", webm: "video/webm" };

/** Phones sometimes give no MIME type; fall back to the file extension. */
function videoType(file: File) {
  if (VIDEO_TYPES.includes(file.type)) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPE[ext] ?? null;
}

function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement("video");
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) && el.duration > 0 ? Math.min(99999, Math.round(el.duration * 10) / 10) : null);
    el.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    el.src = url;
  });
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;

// =============================================================================
// Upload (resumable, straight to private storage)
// =============================================================================
export function VideoUploader({
  studentId,
  maxMb,
  today,
  coach = false,
  lessons = [],
}: {
  studentId: string;
  maxMb: number;
  today: string;
  /** Coaches may keep a video coach-only and link it to a lesson. */
  coach?: boolean;
  lessons?: { id: string; label: string }[];
}) {
  const router = useRouter();
  const u = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<Upload | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => void uploadRef.current?.abort(), []);

  async function pick(f: File | null) {
    setError(null);
    setDone(false);
    setFile(null);
    setDuration(null);
    if (!f) return;
    if (!videoType(f)) return setError("Choose an MP4, MOV or WEBM video.");
    if (f.size > maxMb * 1024 * 1024) return setError(`This video is ${mb(f.size)} — the limit is ${maxMb} MB. Trim it or record a shorter clip.`);
    setFile(f);
    setDuration(await readDuration(f));
  }

  async function start(form: HTMLFormElement) {
    if (!file) return setError("Choose a video first.");
    const type = videoType(file)!;
    const fd = new FormData(form);
    const get = (k: string) => {
      const v = fd.get(k);
      return typeof v === "string" && v.trim() ? v.trim() : null;
    };
    setBusy(true);
    setError(null);
    setProgress(0);
    const supabase = createClient();
    const { data, error: startError } = await supabase.rpc("start_video_upload", {
      p_student_id: studentId,
      p_mime_type: type,
      p_size_bytes: file.size,
      p_title: get("title"),
      p_camera_angle: get("camera_angle"),
      p_club: get("club"),
      p_captured_on: get("captured_on"),
      p_booking_id: get("booking_id"),
      p_note_id: null,
      p_shared: coach ? fd.get("shared") === "on" : true,
    });
    if (startError || !data) {
      setBusy(false);
      setProgress(null);
      return setError(friendlyError(startError));
    }
    const ticket = data as { id: string; path: string; bucket: string };

    const upload = new Upload(file, {
      endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 2000, 5000, 10000, 20000, 30000],
      chunkSize: CHUNK,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      storeFingerprintForResuming: false,
      headers: { "x-upsert": "false" },
      metadata: { bucketName: VIDEO_BUCKET, objectName: ticket.path, contentType: type, cacheControl: "3600" },
      // Fresh token on every request, so long uploads survive a token refresh.
      onBeforeRequest: async (req) => {
        const { data: s } = await supabase.auth.getSession();
        req.setHeader("authorization", `Bearer ${s.session?.access_token ?? ""}`);
      },
      onProgress: (sent, total) => setProgress(total ? Math.round((sent / total) * 100) : 0),
      onError: (e) => {
        uploadRef.current = null;
        setBusy(false);
        setProgress(null);
        setError(`The upload stopped (${e.message.split("\n")[0]}). Check your connection and try again.`);
      },
      onSuccess: async () => {
        uploadRef.current = null;
        const { error: finishError } = await supabase.rpc("finish_video_upload", { p_id: ticket.id, p_duration_seconds: duration });
        setBusy(false);
        setProgress(null);
        if (finishError) return setError(friendlyError(finishError));
        setDone(true);
        setFile(null);
        form.reset();
        if (fileRef.current) fileRef.current.value = "";
        router.refresh();
      },
    });
    uploadRef.current = upload;
    upload.start();
  }

  function cancel() {
    uploadRef.current?.abort(true);
    uploadRef.current = null;
    setBusy(false);
    setProgress(null);
    setError("Upload cancelled.");
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void start(e.currentTarget);
      }}
      noValidate
    >
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="success">Video uploaded.</Alert>}
      <div>
        <input
          ref={fileRef}
          id={`${u}-file`}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
          className="sr-only"
          disabled={busy}
          onChange={(e) => void pick(e.target.files?.[0] ?? null)}
        />
        <label
          htmlFor={`${u}-file`}
          className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-silver bg-paper px-4 py-4 text-sm hover:border-ink"
        >
          <Video className="h-5 w-5 shrink-0 text-slate" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {file ? (
              <>
                <span className="block truncate font-medium">{file.name}</span>
                <span className="text-xs text-slate">
                  {mb(file.size)}
                  {duration ? ` · ${duration.toFixed(1)} s` : ""}
                </span>
              </>
            ) : (
              <>
                <span className="block font-medium">Choose or record a swing video</span>
                <span className="text-xs text-slate">MP4, MOV or WEBM · up to {maxMb} MB</span>
              </>
            )}
          </span>
        </label>
      </div>
      {file && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title (optional)" htmlFor={`${u}-title`}>
              <Input id={`${u}-title`} name="title" maxLength={120} placeholder="e.g. Driver — face on" disabled={busy} />
            </Field>
            <Field label="Recorded on" htmlFor={`${u}-captured_on`}>
              <Input id={`${u}-captured_on`} name="captured_on" type="date" max={today} defaultValue={today} disabled={busy} />
            </Field>
            <Field label="Camera" htmlFor={`${u}-camera_angle`}>
              <Select id={`${u}-camera_angle`} name="camera_angle" defaultValue="" disabled={busy}>
                <option value="">—</option>
                {CAMERA_ANGLES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Club (optional)" htmlFor={`${u}-club`}>
              <Input id={`${u}-club`} name="club" maxLength={40} placeholder="e.g. 7 iron" disabled={busy} />
            </Field>
            {coach && lessons.length > 0 && (
              <Field label="Lesson (optional)" htmlFor={`${u}-booking_id`} className="sm:col-span-2">
                <Select id={`${u}-booking_id`} name="booking_id" defaultValue="" disabled={busy}>
                  <option value="">Not linked to a lesson</option>
                  {lessons.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {coach && <Checkbox name="shared" defaultChecked label="Student and parents can see this video" disabled={busy} />}
        </>
      )}
      {progress !== null && (
        <div>
          <div className="h-2 overflow-hidden rounded-full bg-mist" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
            <div className="h-full bg-ink transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-slate">
            Uploading… {progress}% — keep this page open. A dropped connection resumes by itself.
          </p>
        </div>
      )}
      <div className="flex justify-end gap-2">
        {busy && (
          <Button type="button" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={!file || busy} loading={busy}>
          <UploadIcon className="h-4 w-4" /> Upload video
        </Button>
      </div>
    </form>
  );
}

// =============================================================================
// Playback: a short-lived signed link, made only when someone presses play
// =============================================================================
export function VideoPlayer({ path, mime }: { path: string; mime: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await createClient().storage.from(VIDEO_BUCKET).createSignedUrl(path, 600);
    setBusy(false);
    if (e || !data?.signedUrl) return setError("This video could not be opened. Refresh the page and try again.");
    setUrl(data.signedUrl);
  }

  if (url) {
    return (
      <video controls playsInline preload="metadata" className="aspect-video w-full rounded-xl bg-ink" onError={() => setError("Playback failed — the link may have expired. Refresh to try again.")}>
        <source src={url} type={mime === "video/quicktime" ? "video/mp4" : mime} />
        <source src={url} />
      </video>
    );
  }
  return (
    <div>
      <button
        type="button"
        onClick={() => void load()}
        disabled={busy}
        className="grid aspect-video w-full place-items-center rounded-xl bg-ink text-white transition hover:bg-graphite disabled:opacity-70"
        aria-label="Play video"
      >
        <span className="grid h-12 w-12 place-items-center rounded-full bg-white/15">
          <Play className="h-6 w-6" aria-hidden="true" />
        </span>
      </button>
      {error && (
        <p className="mt-1.5 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

// =============================================================================
// Delete: the file first (storage checks who may), then the record
// =============================================================================
export function DeleteVideoButton({ id, path }: { id: string; path: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  async function remove() {
    setError(null);
    const supabase = createClient();
    const { error: fileError } = await supabase.storage.from(VIDEO_BUCKET).remove([path]);
    if (fileError) return setError("The video file could not be deleted. Please try again.");
    const { error: rowError } = await supabase.rpc("delete_swing_video", { p_id: id });
    if (rowError) return setError(friendlyError(rowError));
    router.refresh();
  }
  return (
    <div>
      <ConfirmDialog
        trigger={
          <>
            <Trash2 className="h-4 w-4" /> Delete
          </>
        }
        triggerVariant="ghost"
        title="Delete this video?"
        description="The video and the coach's feedback on it are removed for everyone."
        confirmLabel="Delete video"
        confirmVariant="danger"
        action={remove}
      />
      {error && (
        <p className="mt-1.5 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
