import { FileText } from "lucide-react";
import { Section } from "@/components/data/table";
import { AddFile } from "@/components/form/add-file";
import { db, fileLinks, rows } from "@/lib/data";
import type { UploadType } from "@/lib/upload";
/** Private files of one record, opened through links that stop working after 15 minutes. */
export async function Files({ type, reference, id, canAdd, title }: { type: UploadType; reference: string; id: string; canAdd: boolean; title: string }) {
  const list = await rows((await db()).from("documents").select("id, file_path, file_name, mime_type").eq("document_type", type).eq("reference_type", reference).eq("reference_id", id).order("created_at"));
  if (!list.length && !canAdd) return null;
  const links = await fileLinks(list.map((x) => x.file_path));
  return <Section title={title}><FileGrid files={list.map((x) => ({ id: x.id, url: links[x.file_path] ?? "", name: x.file_name || title, pdf: x.mime_type === "application/pdf" }))} />{canAdd && <AddFile type={type} reference={reference} id={id} />}</Section>;
}
export function FileGrid({ files }: { files: { id: string; url: string; name: string; pdf: boolean }[] }) {
  if (!files.length) return null;
  return <div className="mb-3 flex flex-wrap gap-3">{files.map((f) => <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className="block size-28 overflow-hidden rounded-xl border bg-card">{f.pdf ? <span className="flex h-full flex-col items-center justify-center gap-2 p-2 text-center text-xs"><FileText className="size-7 text-primary" aria-hidden /><span className="w-full truncate">{f.name}</span></span> :
    // eslint-disable-next-line @next/next/no-img-element
    <img src={f.url} alt={f.name} loading="lazy" className="size-full object-cover" />}</a>)}</div>;
}
