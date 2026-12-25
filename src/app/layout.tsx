import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Flexmatica", template: "%s | Flexmatica" }, description: "Your client signs once, and you get paid every month.", robots: { index: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="light">
      <body>{children}</body>
    </html>
  );
}
