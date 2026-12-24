import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import { Toaster } from "sonner";
import { OfflineBanner, ServiceWorkerRegister } from "@/components/pwa/pwa";
import { APP_NAME } from "@/lib/env";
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
export const viewport: Viewport = { themeColor: "#14284b", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <OfflineBanner />
        <ServiceWorkerRegister />
        {children}
        <Toaster position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
