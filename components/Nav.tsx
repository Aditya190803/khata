"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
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
  const nav = useRef<HTMLElement>(null);

  // On a phone the links scroll sideways, so bring the current one into view.
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (nav.current && current) nav.current.scrollLeft = current.offsetLeft - nav.current.offsetLeft - 16;
  }, [path]);

  const groups = [
    [
      { href: "/overview", label: "Overview", Icon: House },
      { href: "/customers", label: words.Customers, Icon: Contact },
      { href: "/suppliers", label: words.Suppliers, Icon: Users },
      ...(showCostCentres ? [{ href: "/cost-centres", label: words.CostCentres, Icon: Layers2 }] : []),
      { href: "/tax", label: "GST and TDS", Icon: Receipt },
    ],
    [
      { href: "/history", label: "History", Icon: History },
      ...(isOwner ? [{ href: "/sync-token", label: "Sync token", Icon: Lock }] : []),
      { href: "/download", label: "Connect Tally", Icon: ArrowDownToLine },
    ],
  ];
  return (
    <nav className="nav" aria-label="Sections" ref={nav}>
      {groups.map((links, i) => (
        <div key={i} className="nav-group">
          {links.map(({ href, label, Icon }) => (
            <Link key={href} href={href} aria-current={path.startsWith(href) ? "page" : undefined}>
              <Icon size={17} />
              <span>{label}</span>
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
