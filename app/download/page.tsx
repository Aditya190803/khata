import type { Metadata } from "next";
import { headers } from "next/headers";
import { CopyText } from "@/components/CopyText";

export const metadata: Metadata = { title: "Connect Tally · Khata" };
export const dynamic = "force-dynamic";

const REPO = "https://github.com/Aditya190803/khata-tally-dashboard";
/** The app version that matches this server's sync format. Change it with each app release. */
const VERSION = "v0.2.0-beta.1";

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
          <p className="eyebrow">Khata Sync for Windows</p>
          <h1>Connect Tally to this dashboard</h1>
          <p className="sub">
            A small app for the PC where Tally runs. It sits by the clock, reads your books and sends them here. It never
            changes anything in Tally.
          </p>
        </div>
        <div className="get">
          <a className="button" href={`${REPO}/releases/download/${VERSION}/KhataSync.exe`}>
            Download for Windows
          </a>
          <a className="faint" href={`${REPO}/releases/tag/${VERSION}`}>
            {VERSION}, release notes
          </a>
        </div>
      </div>

      <section className="grid grid-main">
        <div className="card">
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
              <p>Your company name exactly as Tally shows it, the sync token from whoever runs this server, and this address:</p>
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
        </div>

        <div className="stack">
          <div className="card">
            <h2>What the tray icon tells you</h2>
            <ul className="rows tray">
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
          </div>
          <div className="card">
            <h2>After that</h2>
            <p className="muted plain">
              It starts with Windows and looks for changes every 5 minutes while Tally is open. When the PC is off, the
              dashboard keeps showing the last figures it received.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
