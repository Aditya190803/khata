"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowDownToLine } from "runeicons-react/icons/ArrowDownToLine";
import { Contact } from "runeicons-react/icons/Contact";
import { History } from "runeicons-react/icons/History";
import { House } from "runeicons-react/icons/House";
import { Layers2 } from "runeicons-react/icons/Layers2";
import { Lock } from "runeicons-react/icons/Lock";
import { Receipt } from "runeicons-react/icons/Receipt";
import { Clapperboard } from "runeicons-react/icons/Clapperboard";

const links = [
  { href: "/overview", label: "Overview", Icon: House, ownerOnly: false, costCentreOnly: false },
  { href: "/clients", label: "Clients", Icon: Contact, ownerOnly: false, costCentreOnly: false },
  { href: "/influencers", label: "Influencers", Icon: Clapperboard, ownerOnly: false, costCentreOnly: false },
  { href: "/campaigns", label: "Campaigns", Icon: Layers2, ownerOnly: false, costCentreOnly: true },
  { href: "/tax", label: "GST & TDS", Icon: Receipt, ownerOnly: false, costCentreOnly: false },
  { href: "/history", label: "History", Icon: History, ownerOnly: false, costCentreOnly: false },
  { href: "/sync-token", label: "Sync token", Icon: Lock, ownerOnly: true, costCentreOnly: false },
  { href: "/download", label: "Connect Tally", Icon: ArrowDownToLine, ownerOnly: false, costCentreOnly: false },
];

export function Nav({
  isOwner = true,
  showCostCentres = false,
}: {
  isOwner?: boolean;
  showCostCentres?: boolean;
}) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Sections">
      {links
        .filter((l) => (!l.ownerOnly || isOwner) && (!l.costCentreOnly || showCostCentres))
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
