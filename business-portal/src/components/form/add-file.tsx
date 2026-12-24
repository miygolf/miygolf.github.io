"use client";
import { useId, useState } from "react";
import { Alert } from "@/components/ui/alert";
import type { UploadType } from "@/lib/upload";
import { useSubmit } from "@/lib/use-submit";
import { PhotoInput } from "./fields";
export function AddFile({ type, reference, id }: { type: UploadType; reference: string; id: string }) {
  const { send, error } = useSubmit("register_document"), uid = useId();
  const [n, setN] = useState(0);
  return <div className="max-w-sm space-y-2">{error && <Alert variant="error">{error}</Alert>}<PhotoInput key={n} id={uid} value="" type={type} onChange={(path, f) => { if (path) send({ document_type: type, file_path: path, file_name: f?.name ?? "", mime_type: f?.type ?? "", size_bytes: String(f?.size ?? ""), reference_type: reference, reference_id: id }, () => setN((x) => x + 1)); }} /></div>;
}
