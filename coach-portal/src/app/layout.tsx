import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import { Toaster } from "sonner";
import { OfflineBanner, ServiceWorkerRegister } from "@/components/pwa/pwa";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Iqbal Yusoff – Personal Golf Coaching Portal", template: "%s · Iqbal Yusoff Golf" },
  description: "Private coaching portal for Iqbal Yusoff – Personal Golf Coach: bookings, lesson reports, swing videos, drills and progress.",
  applicationName: "Iqbal Yusoff Golf",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Iqbal Golf", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/favicon-48.png", sizes: "48x48", type: "image/png" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }] },
  other: { "apple-mobile-web-app-capable": "yes" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#1f4d3a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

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
