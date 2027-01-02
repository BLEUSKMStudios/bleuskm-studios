import type { Metadata, Viewport } from "next";
import { League_Spartan } from "next/font/google";
import "./globals.css";

const spartan = League_Spartan({ subsets: ["latin"], weight: ["400", "600", "900"], display: "swap" });

export const metadata: Metadata = {
  title: "BLEUSKM Studio OS",
  description: "Internal production hub for BLEUSKM Studios.",
  applicationName: "BLEUSKM",
  appleWebApp: { capable: true, title: "BLEUSKM", statusBarStyle: "black" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#08080a", interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={spartan.className}>
      <body>{children}</body>
    </html>
  );
}
