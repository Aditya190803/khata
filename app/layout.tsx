import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Nav } from "@/components/Nav";
import { ago, isStale, shortDate } from "@/lib/format";
import { loadBooks } from "@/lib/store";
import "./globals.css";

export const metadata: Metadata = {
  title: "Khata · Payments dashboard",
  description: "Money received, still to receive from clients, and still to pay influencers, from TallyPrime.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const books = await loadBooks();
  const stale = !books.isSample && isStale(books.synced_at);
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
            <div className="sync" title={`Last pushed from Tally at ${books.synced_at}`}>
              <span className={`sync-dot${books.isSample || stale ? " sample" : ""}`} />
              <span className="sync-text">
                {books.isSample
                  ? `Sample data · as of ${shortDate(books.synced_at)}`
                  : `Synced from Tally ${ago(books.synced_at)}`}
              </span>
            </div>
          </div>
        </header>
        <main className="page">
          {stale && (
            <p className="notice" role="status">
              Nothing has arrived from Tally for over a day, so these figures are from {shortDate(books.synced_at)}. Check
              that Tally and Khata Sync are running on the office PC, or <a href="/download">set it up again</a>.
            </p>
          )}
          {children}
        </main>
      </body>
    </html>
  );
}
