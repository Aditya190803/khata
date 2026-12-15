import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Nav } from "@/components/Nav";
import { ago, shortDate } from "@/lib/format";
import { loadBooks } from "@/lib/store";
import "./globals.css";

export const metadata: Metadata = {
  title: "Khata · Payments dashboard",
  description: "Money received, still to receive from clients, and still to pay influencers, from TallyPrime.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const books = await loadBooks();
  return (
    <html lang="en-IN" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <header className="topbar">
          <div className="topbar-inner">
            <a href="/" className="brand" aria-label="Khata home">
              <span className="brand-mark">₹</span>
              Khata
            </a>
            <Nav />
            <div className="sync" title={`Last pushed from Tally at ${books.syncedAt}`}>
              <span className={`sync-dot${books.isSample ? " sample" : ""}`} />
              <span className="sync-text">
                {books.isSample
                  ? `Sample data · as of ${shortDate(books.syncedAt)}`
                  : `Synced from Tally ${ago(books.syncedAt)}`}
              </span>
            </div>
          </div>
        </header>
        <main className="page">{children}</main>
      </body>
    </html>
  );
}
