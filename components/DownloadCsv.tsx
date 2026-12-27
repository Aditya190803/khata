import { ArrowDownToLine } from "runeicons-react/icons/ArrowDownToLine";

export function DownloadCsv({ href, label = "Download CSV" }: { href: string; label?: string }) {
  return (
    <a className="button quiet no-print" href={href}>
      <ArrowDownToLine size={15} /> {label}
    </a>
  );
}
