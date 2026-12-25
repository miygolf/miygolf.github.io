import { Mark } from "@/components/shell/mark";
import { APP_NAME } from "@/lib/env";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <div className="mb-6 flex items-center gap-3"><Mark className="size-16 border" /><span className="text-lg font-semibold tracking-tight">{APP_NAME}</span></div>
      <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-8">{children}</div>
      <p className="mt-6 text-center text-xs text-muted-foreground">Private portal. Access is by invitation only.</p>
    </main>
  );
}
