import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Khata, a payments dashboard for TallyPrime",
  description:
    "See what clients owe you, what is late and which influencers to pay next, straight from TallyPrime.",
};

// Public pages use this layout too, so it must never read the books.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
