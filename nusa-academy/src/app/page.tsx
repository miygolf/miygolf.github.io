import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthHashHandler } from "@/components/auth/auth-hash-handler";
import { getSiteOrNull } from "@/features/site/data";
import { SiteFrame } from "@/features/site/frame";
import { HomePage } from "@/features/site/home";
import { siteMetadata } from "@/features/site/metadata";
import { SimpleLanding } from "@/features/site/simple-landing";
import { getAccess, defaultPortalPath } from "@/lib/auth/access";
import { isSupabaseConfigured } from "@/lib/env";

type HomeProps = { searchParams: Promise<{ code?: string; token_hash?: string; type?: string }> };

export const generateMetadata = (): Promise<Metadata> => siteMetadata({ path: "/" });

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

  const site = await getSiteOrNull();
  return (
    <>
      {isSupabaseConfigured && <AuthHashHandler />}
      {site ? (
        <SiteFrame site={site}>
          <HomePage site={site} />
        </SiteFrame>
      ) : (
        <SimpleLanding />
      )}
    </>
  );
}
