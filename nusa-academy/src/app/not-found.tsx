import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p className="text-sm font-medium uppercase tracking-[0.25em] text-slate">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">This page is off the fairway</h1>
        <p className="mt-2 text-sm text-slate">It may have moved, or you may not have access.</p>
        <ButtonLink href="/" className="mt-6">
          Go home
        </ButtonLink>
      </div>
    </div>
  );
}
