/** The MIY Golf logo. It always sits on white, so it reads the same on every background. */
export function Mark({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <span className={`inline-block overflow-hidden rounded-xl bg-white ${className ?? ""}`}><img src="/icons/logo.webp" alt="" width={160} height={160} className="size-full object-contain" /></span>;
}
