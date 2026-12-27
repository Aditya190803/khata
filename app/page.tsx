import Link from "next/link";
import { ArrowRight } from "runeicons-react/icons/ArrowRight";
import { Brand } from "@/components/Brand";

// Public, so it must never read the books. The pictures are of the made-up sample books.
export const dynamic = "force-static";

const REPO = "https://github.com/Aditya190803/khata";

const DARK = "(prefers-color-scheme: dark)";
const PHONE = "(max-width: 620px)";

/** A picture of the product that follows the visitor's theme and screen size. */
function Shot({ name, width, height, alt, eager }: { name: string; width: number; height: number; alt: string; eager?: boolean }) {
  return (
    <figure>
      <picture>
        <source srcSet={`/shots/${name}-phone-dark.webp`} media={`${PHONE} and ${DARK}`} width={390} height={620} />
        <source srcSet={`/shots/${name}-phone-light.webp`} media={PHONE} width={390} height={620} />
        <source srcSet={`/shots/${name}-dark.webp`} media={DARK} />
        <img src={`/shots/${name}-light.webp`} width={width} height={height} alt={alt} loading={eager ? "eager" : "lazy"} />
      </picture>
    </figure>
  );
}

export default function Landing() {
  return (
    <div className="site">
      <header className="site-head">
        <Brand href="/" />
        <nav aria-label="Site">
          <a href={REPO}>GitHub</a>
          <Link href="/login">Sign in</Link>
        </nav>
      </header>

      <main>
        <section className="hero">
          <h1>Know who owes you, and who to pay next</h1>
          <p>Khata turns your TallyPrime books into a clear dashboard of what to collect, what to pay and what is late.</p>
          <Link href="/login" className="button">
            Sign in <ArrowRight size={17} />
          </Link>
          <Shot
            name="overview"
            width={1280}
            height={720}
            eager
            alt="The Khata overview: money to receive, money to pay, and a chart of every open bill by when it is due"
          />
        </section>

        <section className="site-block">
          <h2>Every customer and supplier in one list</h2>
          <p>
            See the balance, what is late and by how long. Open a name for its bills and the full statement. It works from
            the groups already in your Tally, whatever your business sells.
          </p>
          <Shot
            name="customers"
            width={1280}
            height={600}
            alt="The customers page: each customer with invoiced, received, outstanding and late amounts and the oldest open bill"
          />
        </section>

        <section className="site-block duo">
          <div>
            <h2>Reminders already written</h2>
            <p>Each late customer has a message listing their bills. Open it in WhatsApp or email and send it yourself.</p>
            <Shot
              name="reminder"
              width={588}
              height={566}
              alt="A payment reminder listing the late invoices, with buttons to open it in WhatsApp or email"
            />
          </div>
          <div>
            <h2>GST and TDS added up</h2>
            <p>What you charged, what you paid and what is still to pay, month by month. Handy before a call with your CA.</p>
            <Shot
              name="tax"
              width={728}
              height={500}
              alt="The GST and TDS page: tax charged on sales, paid on purchases, paid to the government and still to pay"
            />
          </div>
        </section>

        <section className="site-block facts">
          <h2>Your accountant keeps using Tally</h2>
          <dl>
            <div>
              <dt>It only reads</dt>
              <dd>A small Windows app sits next to Tally and reads the books. It never changes an entry.</dd>
            </div>
            <div>
              <dt>You check it first</dt>
              <dd>The app shows its totals beside the reports to compare in Tally. Nothing is sent until you say they match.</dd>
            </div>
            <div>
              <dt>It keeps itself current</dt>
              <dd>While Tally is open, new entries reach the dashboard within about five minutes.</dd>
            </div>
            <div>
              <dt>It stays private</dt>
              <dd>The books go to your own copy of Khata, behind your own password.</dd>
            </div>
          </dl>
        </section>
      </main>

      <footer className="site-foot">
        <p>The figures on this page are made up. Khata is not made by Tally Solutions.</p>
      </footer>
    </div>
  );
}
