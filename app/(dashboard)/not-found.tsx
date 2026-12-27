import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1>Not in the books</h1>
      <p className="sub">
        That client or influencer isn&apos;t in the latest sync from Tally. <Link href="/overview">Back to the overview</Link>
      </p>
    </>
  );
}
