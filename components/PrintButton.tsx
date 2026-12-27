"use client";

import { Printer } from "runeicons-react/icons/Printer";

export function PrintButton({ label = "Print / PDF" }: { label?: string }) {
  return (
    <button type="button" className="no-print" onClick={() => window.print()}>
      <Printer size={15} /> {label}
    </button>
  );
}
