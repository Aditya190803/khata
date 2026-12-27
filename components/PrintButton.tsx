"use client";

import { Printer } from "runeicons-react/icons/Printer";

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" className="button quiet print no-print" onClick={() => window.print()}>
      <Printer size={15} /> {label}
    </button>
  );
}
