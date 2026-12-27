import type { Metadata } from "next";
import Link from "next/link";
import { ClockAlert } from "runeicons-react/icons/ClockAlert";
import { LogOut } from "runeicons-react/icons/LogOut";
import { RotateCw } from "runeicons-react/icons/RotateCw";
import { signOut } from "@/app/login/actions";
import { Brand } from "@/components/Brand";
import { Nav } from "@/components/Nav";
import { currentRole } from "@/lib/auth";
import { hasCostCentres } from "@/lib/cost-centres";
import { ago, shortDate } from "@/lib/format";
import { evaluateHealth, staleThresholdLabel } from "@/lib/health";
import { canManage, hasLogin } from "@/lib/session";
import { loadBooks } from "@/lib/store";
import { resolveWords } from "@/lib/words";

export const metadata: Metadata = { title: "Khata dashboard", robots: { index: false } };

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [books, role] = await Promise.all([loadBooks(), currentRole()]);
  const health = evaluateHealth(books);
  const stale = health.stale;
  const isOwner = canManage(role);
  const showCostCentres = hasCostCentres(books);
  const words = resolveWords(books);
  return (
    <div className="shell">
      <header className="side">
        <Brand href="/overview" />
        <Nav isOwner={isOwner} showCostCentres={showCostCentres} words={words} />
        <p className={stale ? "sync late" : "sync"} title={`Last pushed from Tally at ${books.synced_at}`}>
          {stale ? <ClockAlert size={15} /> : <RotateCw size={15} />}
          <span>
            {books.isSample ? "Sample data" : stale ? "Books out of date" : "Synced from Tally"}
            <br />
            {books.isSample ? `As of ${shortDate(books.synced_at)}` : ago(books.synced_at)}
            {hasLogin() && role === "accountant" && (
              <>
                <br />
                Signed in as accountant
              </>
            )}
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
            Nothing has arrived from Tally for over {staleThresholdLabel(health.staleAfterHours)}. The last sync was{" "}
            {ago(books.synced_at)}, on {shortDate(books.synced_at)}. Check that Tally and Khata Sync are running on the office PC, or{" "}
            <Link href="/download">set it up again</Link>.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
