import type { Metadata } from "next";
import { Geist, Geist_Mono, Podkova } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const podkova = Podkova({
  variable: "--font-podkova",
  subsets: ["latin"],
  weight: ["600", "700"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Fik Studio",
  description: "Vision to Reality: speak an idea, watch it built in CAD, get it made",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${podkova.variable}`}>
      <body>{children}</body>
    </html>
  );
}
