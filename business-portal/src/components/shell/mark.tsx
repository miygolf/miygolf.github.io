/** Three rising bars, one for each activity, and a flag. */
export function Mark({ className }: { className?: string }) {
  return <svg viewBox="0 0 48 48" className={className} aria-hidden><rect width="48" height="48" rx="11" fill="#14284b" /><path d="M11 35V27M20 35V21M29 35V11" stroke="#fff" strokeWidth="5" strokeLinecap="round" /><path d="M31.5 11.5 40 15l-8.500 3.500z" fill="#e8a33d" /></svg>;
}
