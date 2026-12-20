import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import TopBar from "@/components/TopBar";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PoliCount — Analizy wyborcze i Sejm Wrapped",
  description:
    "Platforma insightów politycznych i demografii gmin dla marketingu wraz z modułem Sejm Wrapped.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pl" className={`${geist.variable} h-full antialiased`}>
      <body className="min-h-full">
        <TopBar />
        {children}
      </body>
    </html>
  );
}