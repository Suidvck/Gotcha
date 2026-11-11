import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gotcha — Face Search",
  description: "ค้นหารูปของคุณจาก Facebook Page ด้วยเทคโนโลยี Face Recognition",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body className="min-h-screen bg-[#04070d] text-slate-50 antialiased">{children}</body>
    </html>
  );
}
