"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowDownToLine } from "runeicons-react/icons/ArrowDownToLine";
import { Contact } from "runeicons-react/icons/Contact";
import { History } from "runeicons-react/icons/History";
import { House } from "runeicons-react/icons/House";
import { Clapperboard } from "runeicons-react/icons/Clapperboard";

const links = [
  { href: "/overview", label: "Overview", Icon: House },
  { href: "/clients", label: "Clients", Icon: Contact },
  { href: "/influencers", label: "Influencers", Icon: Clapperboard },
  { href: "/history", label: "History", Icon: History },
  { href: "/download", label: "Connect Tally", Icon: ArrowDownToLine },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Sections">
      {links.map(({ href, label, Icon }) => {
        const active = path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}>
            <Icon size={17} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
