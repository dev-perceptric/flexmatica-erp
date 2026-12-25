import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Flexmatica", template: "%s | Flexmatica" }, description: "Proposals, contracts and monthly billing for agencies.", robots: { index: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="light">
      <body>{children}</body>
    </html>
  );
}
