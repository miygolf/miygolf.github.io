import { Logo } from "@/components/brand/logo";
import { JOURNEY_STAGES } from "@/components/brand/stages";
import Link from "next/link";
import { academyName } from "@/lib/academy";
import { BRAND } from "@/lib/brand";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[34rem] w-[34rem] rounded-full border border-steel" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-[26rem] w-[26rem] rounded-full border border-steel/70" />
        <Link href="/">
          <Logo onDark />
        </Link>
        <div className="mt-auto max-w-md">
          <p className="text-xs font-medium uppercase tracking-[0.3em] text-silver">The {BRAND.journey}</p>
          <h2 className="silver-text mt-3 text-4xl font-semibold leading-tight tracking-tight">Every golfer. One clear path.</h2>
          <ol className="mt-10 space-y-5">
            {JOURNEY_STAGES.map((s, i) => (
              <li key={s.key} className="flex items-center gap-4">
                <span className="grid h-10 w-10 place-items-center rounded-xl border border-steel bg-graphite text-sm font-semibold text-white">{s.letter}</span>
                <span>
                  <span className="block text-sm font-semibold">{s.name}</span>
                  <span className="block text-sm text-silver/80">{s.line}</span>
                </span>
                {i < 3 && <span className="sr-only">then</span>}
              </li>
            ))}
          </ol>
        </div>
      </aside>
      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden">
          <Link href="/">
            <Logo />
          </Link>
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
        <p className="text-center text-xs text-slate">
          © {new Date().getFullYear()} {await academyName()} ·{" "}
          <Link href="/privacy" className="underline underline-offset-2">
            Privacy notice
          </Link>
        </p>
      </main>
    </div>
  );
}
