import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ArrowDownToLine } from "runeicons-react/icons/ArrowDownToLine";
import { CopyText } from "@/components/CopyText";

export const metadata: Metadata = { title: "Connect Tally, Khata" };
export const dynamic = "force-dynamic";

const REPO = "https://github.com/Aditya190803/khata";
/** The app version that matches this server's sync format. Change it with each app release. */
const VERSION = "v0.2.0-beta.3";

const states = [
  { tone: "good", name: "Green", meaning: "Synced. Nothing to do." },
  { tone: "warning", name: "Amber", meaning: "Reading Tally, or waiting for you to finish setting up." },
  { tone: "critical", name: "Red", meaning: "The last sync failed. Usually Tally is closed or the company isn't open." },
];

export default async function Download() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-dashboard";
  const local = /^(localhost|127\.|\[::1\])/.test(host);
  const origin = `${h.get("x-forwarded-proto") ?? (local ? "http" : "https")}://${host}`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Connect Tally to this dashboard</h1>
          <p className="sub">
            A small app for the PC where Tally runs. It sits by the clock, reads your books and sends them here. It never
            changes anything in Tally.
          </p>
        </div>
        <div className="get">
          <a className="button" href={`${REPO}/releases/download/${VERSION}/KhataSync.exe`}>
            <ArrowDownToLine size={17} /> Download for Windows
          </a>
          <a className="faint" href={`${REPO}/releases/tag/${VERSION}`}>
            {VERSION}, release notes
          </a>
        </div>
      </div>

      <div className="split wide">
        <section className="block">
          <h2>Set it up once</h2>
          <ol className="steps">
            <li>
              <h3>Let Tally answer</h3>
              <p>
                In TallyPrime, press F1, then Settings, Connectivity, Client/Server configuration. Set TallyPrime to act as{" "}
                <strong>Both</strong> on port <strong>9000</strong>, and keep your company open.
              </p>
            </li>
            <li>
              <h3>Open KhataSync.exe on that PC</h3>
              <p>
                If Windows says it protected your PC, choose More info, then Run anyway. It says that because the app isn&apos;t
                signed. Only do this for the copy you downloaded from here.
              </p>
            </li>
            <li>
              <h3>Fill in three things</h3>
              <p>Your company name exactly as Tally shows it, a token from the <Link href="/sync-token">Sync token</Link> page, and this address:</p>
              <CopyText text={origin} />
            </li>
            <li>
              <h3>Compare the totals</h3>
              <p>
                The app shows what it read. Hold it against Group Summary, Bills Receivable and Bills Payable in Tally. Nothing
                is sent until you press <strong>Totals match, start syncing</strong>.
              </p>
            </li>
          </ol>
        </section>

        <div>
          <section className="block">
            <h2>What the tray icon tells you</h2>
            <ul className="tray">
              {states.map((s) => (
                <li key={s.name}>
                  <span className={`tray-icon ${s.tone}`} aria-hidden>
                    K
                  </span>
                  <span>
                    <strong>{s.name}</strong>
                    <span className="muted">{s.meaning}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className="block">
            <h2>After that</h2>
            <p className="sub">
              It starts with Windows and looks for changes every 5 minutes while Tally is open. When the PC is off, the
              dashboard keeps showing the last figures it received.
            </p>
          </section>
        </div>
      </div>
    </>
  );
}
