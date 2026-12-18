import { BrandLockup } from "@/components/brand-logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-primary p-12 text-white lg:flex">
        <BrandLockup light />
        <div className="relative z-10 max-w-md">
          <p className="text-3xl font-semibold leading-tight tracking-tight">Your game, one lesson at a time.</p>
          <p className="mt-4 text-white/75">Bookings, lesson reports, swing videos, drills and progress — all in one private place with your coach.</p>
        </div>
        <p className="text-xs text-white/50">Private coaching portal · Invite and approval only</p>
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-32 size-[28rem] rounded-full border border-white/10" />
        <div aria-hidden className="pointer-events-none absolute -bottom-12 -right-12 size-72 rounded-full border border-accent/30" />
      </aside>
      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden"><BrandLockup /></div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
      </main>
    </div>
  );
}
