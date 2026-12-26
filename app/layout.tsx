import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { ClockAlert } from "runeicons-react/icons/ClockAlert";
import { IndianRupee } from "runeicons-react/icons/IndianRupee";
import { RotateCw } from "runeicons-react/icons/RotateCw";
import { Nav } from "@/components/Nav";
import { ago, isStale, shortDate } from "@/lib/format";
import { loadBooks } from "@/lib/store";
import "./globals.css";

export const metadata: Metadata = {
  title: "Khata payments dashboard",
  description: "Money received, still to receive from clients, and still to pay influencers, from TallyPrime.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const books = await loadBooks();
  const stale = !books.isSample && isStale(books.synced_at);
  return (
    <html lang="en-IN" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <div className="shell">
          <header className="side">
            <a href="/" className="brand" aria-label="Khata home">
              <span className="brand-mark">
                <IndianRupee size={16} />
              </span>
              Khata
            </a>
            <Nav />
            <p className={stale ? "sync late" : "sync"} title={`Last pushed from Tally at ${books.synced_at}`}>
              {stale ? <ClockAlert size={15} /> : <RotateCw size={15} />}
              <span>
                {books.isSample ? "Sample data" : "Synced from Tally"}
                <br />
                {books.isSample ? `As of ${shortDate(books.synced_at)}` : ago(books.synced_at)}
              </span>
            </p>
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
        </div>
      </body>
    </html>
  );
}
