"use client";
import { useState } from "react";
import { FileDown, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

/** 012-345 6789 -> 60123456789 for wa.me */
export function waNumber(phone?: string | null) { const d = (phone ?? "").replace(/\D/g, ""); return !d ? "" : d.startsWith("60") ? d : d.startsWith("0") ? `6${d}` : d; }

/** Sends the PDF itself through the phone's share sheet (WhatsApp, e-mail). Where that is missing: download, then open WhatsApp with a message. */
export function DocButtons({ url, file, text, phone }: { url: string; file: string; text: string; phone?: string | null }) {
  const [busy, setBusy] = useState(false);
  const ready = useHydrated();
  const share = async () => {
    setBusy(true);
    try {
      const res = await fetch(url); if (!res.ok) throw new Error();
      const blob = await res.blob(), f = new File([blob], file, { type: "application/pdf" });
      if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], text }); return; } catch (e) { if ((e as Error).name === "AbortError") return; } }
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      window.open(`https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
      toast.info("The PDF was downloaded. Attach it in WhatsApp.");
    } catch { toast.error("The PDF could not be made. Try again."); } finally { setBusy(false); }
  };
  return <><a href={`${url}${url.includes("?") ? "&" : "?"}download=1`} className={buttonVariants({ variant: "outline" })}><FileDown aria-hidden /> PDF</a><Button type="button" variant="outline" loading={busy} disabled={!ready} onClick={share}><Share2 aria-hidden /> Share</Button></>;
}
