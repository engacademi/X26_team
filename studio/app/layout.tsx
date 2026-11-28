import type { Metadata } from "next";
import { DM_Mono } from "next/font/google";
import "./globals.css";

// VoiceOS type: SF Pro through the system stack for UI text (see studio.module.css), DM Mono for data.
const dmMono = DM_Mono({
  variable: "--font-mono",
  weight: ["400", "500"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Vision Studio",
  description: "Vision to Reality: speak an idea, watch it built in CAD, get it made",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={dmMono.variable}>
      <body>{children}</body>
    </html>
  );
}
