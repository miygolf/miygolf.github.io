"use client";
import { useRef, useState, useTransition } from "react";
import { Camera, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { AVATAR_MAX_BYTES } from "@/lib/avatar";
import { removeAvatar, uploadAvatar } from "@/lib/clients/actions";

export function AvatarUploader({ name, url }: { name: string; url: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [preview, setPreview] = useState<string | null>(null);

  function onPick(file: File | undefined) {
    if (!file) return;
    if (file.size > AVATAR_MAX_BYTES) return void toast.error("That photo is over 2 MB. Choose a smaller one.");
    const local = URL.createObjectURL(file);
    setPreview(local);
    const fd = new FormData();
    fd.set("avatar", file);
    start(async () => {
      const r = await uploadAvatar(fd);
      if (r.ok) toast.success(r.message);
      else { toast.error(r.error); setPreview(null); }
      URL.revokeObjectURL(local);
      if (input.current) input.current.value = "";
    });
  }

  return (
    <div className="flex items-center gap-4">
      <UserAvatar name={name} url={preview ?? url} className="size-20 text-xl" />
      <div className="flex flex-col gap-2 sm:flex-row">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose a profile photo" onChange={(e) => onPick(e.target.files?.[0])} />
        <Button type="button" variant="outline" size="sm" loading={pending} onClick={() => input.current?.click()}><Camera aria-hidden /> {url ? "Change photo" : "Add photo"}</Button>
        {url && !pending && (
          <Button type="button" variant="ghost" size="sm" onClick={() => start(async () => { const r = await removeAvatar(); if (r.ok) toast.success(r.message); else toast.error(r.error); })}>
            <Trash2 aria-hidden /> Remove
          </Button>
        )}
      </div>
    </div>
  );
}
