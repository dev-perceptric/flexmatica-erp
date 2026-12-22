import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { LEDE, TITLE } from "@/content";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/inter/wght.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://flexmatica.com"),
  title: TITLE,
  description: LEDE,
  alternates: { canonical: "/" },
  openGraph: { title: "Flexible ERP: fitted to you, ready to grow", description: LEDE, url: "/", siteName: "Flexmatica", type: "website", images: [{ url: "/share.png", width: 1200, height: 630, alt: "Flexmatica. Flexible ERP: fitted to you, ready to grow" }] },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
