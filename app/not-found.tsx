import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card empty" style={{ padding: 48 }}>
      <h1 style={{ fontSize: 20 }}>Not in the books</h1>
      <p className="sub">That client or influencer isn&apos;t in the latest sync from Tally.</p>
      <p>
        <Link href="/">Back to the overview</Link>
      </p>
    </div>
  );
}
