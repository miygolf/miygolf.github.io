import { cn, initials } from "@/lib/utils";

/** Signed-URL photo when there is one, initials otherwise. Plain <img>: the URL is private and short-lived. */
export function UserAvatar({ name, url, className }: { name: string; url?: string | null; className?: string }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" loading="lazy" decoding="async" className={cn("size-10 shrink-0 rounded-full object-cover", className)} />;
  }
  return (
    <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold text-primary", className)}>
      {initials(name)}
    </span>
  );
}
