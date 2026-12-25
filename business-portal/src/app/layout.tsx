import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import { OfflineBanner, ServiceWorkerRegister } from "@/components/pwa/pwa";
import { Toasts } from "@/components/shell/look";
import { APP_NAME } from "@/lib/env";
import { LOOK_SCRIPT } from "@/lib/look-script";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: "Private accounting and business management portal.",
  applicationName: APP_NAME,
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Business", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/favicon-48.png", sizes: "48x48", type: "image/png" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }] },
  other: { "apple-mobile-web-app-capable": "yes" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { themeColor: "#173d29", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: LOOK_SCRIPT }} /></head>
      <body>
        <OfflineBanner />
        <ServiceWorkerRegister />
        {children}
        <Toasts />
      </body>
    </html>
  );
}
