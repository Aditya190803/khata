import Link from "next/link";
import { loadBooks } from "@/lib/store";
import { resolveWords } from "@/lib/words";

export default async function NotFound() {
  const words = resolveWords(await loadBooks());
  return (
    <>
      <h1>Not in the books</h1>
      <p className="sub">
        That {words.customer} or {words.supplier} isn&apos;t in the latest sync from Tally.{" "}
        <Link href="/overview">Back to the overview</Link>
      </p>
    </>
  );
}
