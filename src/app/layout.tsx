import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Asway Meeting",
  description: "Rapat video online dari browser. Online video meetings in your browser.",
  // Link undangan memuat passcode; jangan bocorkan ke situs lain.
  referrer: "same-origin",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      {/* Ekstensi browser (misalnya ColorZilla) menambah atribut ke <body> sebelum React siap. Hanya berlaku
          untuk elemen ini; perbedaan di dalam children tetap dilaporkan. */}
      <body className="font-sans" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
