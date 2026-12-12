import { AuthHashHandler } from "@/components/auth/auth-hash-handler";

/** Landing spot for email links whose session is in the URL fragment (see AuthHashHandler). */
export default async function AuthFinishPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="grid min-h-dvh place-items-center px-6 text-center text-sm text-slate">
      <p role="status">Signing you in…</p>
      <AuthHashHandler next={next} fallback="/login?error=link" />
    </div>
  );
}
