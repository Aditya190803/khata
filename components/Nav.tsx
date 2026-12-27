"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowDownToLine } from "runeicons-react/icons/ArrowDownToLine";
import { Contact } from "runeicons-react/icons/Contact";
import { History } from "runeicons-react/icons/History";
import { House } from "runeicons-react/icons/House";
import { Lock } from "runeicons-react/icons/Lock";
import { Receipt } from "runeicons-react/icons/Receipt";
import { Clapperboard } from "runeicons-react/icons/Clapperboard";

const links = [
  { href: "/overview", label: "Overview", Icon: House, ownerOnly: false },
  { href: "/clients", label: "Clients", Icon: Contact, ownerOnly: false },
  { href: "/influencers", label: "Influencers", Icon: Clapperboard, ownerOnly: false },
  { href: "/tax", label: "GST & TDS", Icon: Receipt, ownerOnly: false },
  { href: "/history", label: "History", Icon: History, ownerOnly: false },
  { href: "/sync-token", label: "Sync token", Icon: Lock, ownerOnly: true },
  { href: "/download", label: "Connect Tally", Icon: ArrowDownToLine, ownerOnly: false },
];

export function Nav({ isOwner = true }: { isOwner?: boolean }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Sections">
      {links
        .filter((l) => !l.ownerOnly || isOwner)
        .map(({ href, label, Icon }) => {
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
