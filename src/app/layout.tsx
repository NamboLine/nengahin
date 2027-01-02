import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://nengahin.vercel.app"),
  title: "NengahIn — Pusat Resolusi Sengketa E-Commerce",
  description:
    "Agen AI menyelidiki bukti sengketa pembeli dan penjual, lalu moderator manusia yang memutuskan.",
  applicationName: "NengahIn",
  appleWebApp: { capable: true, title: "NengahIn" },
};

export const viewport: Viewport = {
  themeColor: "#0B3D78",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
