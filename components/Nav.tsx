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
import { Users } from "runeicons-react/icons/Users";
import { defaultGeneralWords, type Words } from "@/lib/words";

export function Nav({
  isOwner = true,
  showCostCentres = false,
  words = defaultGeneralWords,
}: {
  isOwner?: boolean;
  showCostCentres?: boolean;
  words?: Words;
}) {
  const path = usePathname();
  const links = [
    { href: "/overview", label: "Overview", Icon: House, show: true },
    { href: "/customers", label: words.Customers, Icon: Contact, show: true },
    { href: "/suppliers", label: words.Suppliers, Icon: Users, show: true },
    { href: "/cost-centres", label: words.CostCentres, Icon: Layers2, show: showCostCentres },
    { href: "/tax", label: "GST & TDS", Icon: Receipt, show: true },
    { href: "/history", label: "History", Icon: History, show: true },
    { href: "/sync-token", label: "Sync token", Icon: Lock, show: isOwner },
    { href: "/download", label: "Connect Tally", Icon: ArrowDownToLine, show: true },
  ];
  return (
    <nav className="nav" aria-label="Sections">
      {links
        .filter((l) => l.show)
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
