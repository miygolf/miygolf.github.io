import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { DemoBanner } from "@/components/demo/demo-banner";
import { ServiceWorkerRegister } from "@/components/pwa/sw-register";
import { academyName } from "@/lib/academy";
import { BRAND, STAGE_NAMES } from "@/lib/brand";
import "./globals.css";

/** Titles use the academy name from Settings. */
export async function generateMetadata(): Promise<Metadata> {
  const name = await academyName();
  return {
    title: { default: name, template: `%s · ${name}` },
    description: `${STAGE_NAMES} — the ${name} platform.`,
    applicationName: name,
    manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, title: name, statusBarStyle: "black-translucent" },
    icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  themeColor: BRAND.themeColor,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-brand={BRAND.id} className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="font-sans">
        <DemoBanner />
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
