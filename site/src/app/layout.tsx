import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { LEDE, TITLE } from "@/content";
import "@fontsource-variable/outfit/wght.css";
import "@fontsource-variable/figtree/wght.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://flexmatica.com"),
  title: TITLE,
  description: LEDE,
  alternates: { canonical: "/" },
  openGraph: { title: "The ERP that fits your business", description: LEDE, url: "/", siteName: "Flexmatica", type: "website", images: [{ url: "/share.png", width: 1200, height: 630, alt: "Flexmatica: the ERP that fits your business" }] },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
