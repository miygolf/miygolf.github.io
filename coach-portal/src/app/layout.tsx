import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Iqbal Yusoff – Personal Golf Coaching Portal", template: "%s · Iqbal Yusoff Golf" },
  description: "Private coaching portal for Iqbal Yusoff – Personal Golf Coach: bookings, lesson reports, swing videos, drills and progress.",
  applicationName: "Iqbal Yusoff Golf",
  robots: { index: false, follow: false },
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
        {children}
        <Toaster position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
