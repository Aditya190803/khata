import type { Metadata } from "next";
import { ClockAlert } from "runeicons-react/icons/ClockAlert";
import { LogOut } from "runeicons-react/icons/LogOut";
import { RotateCw } from "runeicons-react/icons/RotateCw";
import { signOut } from "@/app/login/actions";
import { Brand } from "@/components/Brand";
import { Nav } from "@/components/Nav";
import { ago, isStale, shortDate } from "@/lib/format";
import { hasLogin } from "@/lib/session";
import { loadBooks } from "@/lib/store";

export const metadata: Metadata = { title: "Khata dashboard", robots: { index: false } };

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const books = await loadBooks();
  const stale = !books.isSample && isStale(books.synced_at);
  return (
    <div className="shell">
      <header className="side">
        <Brand href="/overview" />
        <Nav />
        <p className={stale ? "sync late" : "sync"} title={`Last pushed from Tally at ${books.synced_at}`}>
          {stale ? <ClockAlert size={15} /> : <RotateCw size={15} />}
          <span>
            {books.isSample ? "Sample data" : "Synced from Tally"}
            <br />
            {books.isSample ? `As of ${shortDate(books.synced_at)}` : ago(books.synced_at)}
          </span>
        </p>
        {hasLogin() && (
          <form action={signOut} className="sign-out">
            <button>
              <LogOut size={17} /> <span>Sign out</span>
            </button>
          </form>
        )}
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
  );
}
