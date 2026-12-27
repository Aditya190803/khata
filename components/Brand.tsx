import Link from "next/link";
import { IndianRupee } from "runeicons-react/icons/IndianRupee";

export function Brand({ href }: { href: string }) {
  return (
    <Link href={href} className="brand" aria-label="Khata home">
      <span className="brand-mark">
        <IndianRupee size={16} />
      </span>
      Khata
    </Link>
  );
}
