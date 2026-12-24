"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("render error", error.digest); }, [error]); // the digest only: never business data
  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">This page could not be loaded</h1>
      <p className="max-w-sm text-sm text-muted-foreground">Nothing was changed. Check your connection and try again.{error.digest && ` If it keeps happening, quote code ${error.digest}.`}</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
