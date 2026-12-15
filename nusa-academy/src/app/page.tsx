import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { JOURNEY_STAGES } from "@/components/brand/stages";
import { AuthHashHandler } from "@/components/auth/auth-hash-handler";
import { ButtonLink } from "@/components/ui/button";
import { getAccess, defaultPortalPath } from "@/lib/auth/access";
import { DEMO_MODE } from "@/lib/demo";
import { isSupabaseConfigured } from "@/lib/env";
import { academyName } from "@/lib/academy";
import { BRAND } from "@/lib/brand";

type HomeProps = { searchParams: Promise<{ code?: string; token_hash?: string; type?: string }> };

export default async function Home({ searchParams }: HomeProps) {
  // Auth emails fall back to the Site URL when their redirect is not allowed:
  // hand the link to the matching auth route instead of showing the landing page.
  const { code, token_hash, type } = await searchParams;
  if (code) redirect(`/auth/callback?code=${encodeURIComponent(code)}`);
  if (token_hash && type) redirect(`/auth/confirm?token_hash=${encodeURIComponent(token_hash)}&type=${encodeURIComponent(type)}`);

  if (isSupabaseConfigured) {
    const access = await getAccess();
    if (access) redirect(defaultPortalPath(access));
  }

  return (
    <div className="min-h-dvh bg-ink text-white">
      {isSupabaseConfigured && <AuthHashHandler />}
      <div className="relative mx-auto flex min-h-dvh max-w-6xl flex-col px-6 py-6 sm:px-10">
        <div className="pointer-events-none absolute right-[-12rem] top-[-10rem] h-[40rem] w-[40rem] rounded-full border border-steel" />
        <div className="pointer-events-none absolute right-[-6rem] top-[-4rem] h-[28rem] w-[28rem] rounded-full border border-steel/60" />
        <header className="relative flex items-center justify-between">
          <Logo onDark />
          <Link href="/login" className="text-sm text-silver hover:text-white">
            Sign in
          </Link>
        </header>

        <section className="relative mt-auto pb-10 pt-24">
          <p className="text-xs font-medium uppercase tracking-[0.32em] text-silver">The {BRAND.journey}</p>
          <h1 className="silver-text mt-4 max-w-3xl text-5xl font-semibold leading-[1.02] tracking-tight sm:text-7xl">
            Nurture. Understand. Strengthen. Achieve.
          </h1>
          <p className="mt-6 max-w-xl text-base text-silver/90 sm:text-lg">
            Book lessons, follow your coach&apos;s feedback, practise with purpose and track every milestone — at every {BRAND.short} location.
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            {DEMO_MODE ? (
              <ButtonLink href="/login" variant="silver" size="lg">
                Try the demo <ArrowRight className="h-4 w-4" />
              </ButtonLink>
            ) : (
              <ButtonLink href="/signup" variant="silver" size="lg">
                Create account <ArrowRight className="h-4 w-4" />
              </ButtonLink>
            )}
            <ButtonLink href="/login" size="lg" className="border border-steel bg-transparent hover:bg-steel">
              Sign in
            </ButtonLink>
          </div>
          {!isSupabaseConfigured && (
            <p className="mt-8 max-w-xl rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-silver">
              Setup needed: this deployment is not connected to the academy database yet. See DEPLOYMENT.md.
            </p>
          )}
        </section>

        <ol className="relative grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-steel bg-steel sm:grid-cols-4">
          {JOURNEY_STAGES.map((s) => (
            <li key={s.key} className="bg-graphite p-5">
              <span className="text-3xl font-semibold text-white/90">{s.letter}</span>
              <p className="mt-3 text-sm font-semibold">{s.name}</p>
              <p className="mt-1 text-sm text-silver/80">{s.line}</p>
            </li>
          ))}
        </ol>
        <footer className="relative mt-8 flex justify-between text-xs text-silver/60">
          <span>© {new Date().getFullYear()} {await academyName()}</span>
          <Link href="/privacy" className="hover:text-white">
            Privacy notice
          </Link>
        </footer>
      </div>
    </div>
  );
}
