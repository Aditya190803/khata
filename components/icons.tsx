type P = { size?: number };
const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const AlertIcon = ({ size = 12 }: P) => (
  <svg {...base(size)}>
    <path d="M8 1.8 14.6 13.4H1.4Z" />
    <path d="M8 6.2v3.2M8 11.6v.1" />
  </svg>
);
export const ClockIcon = ({ size = 12 }: P) => (
  <svg {...base(size)}>
    <circle cx="8" cy="8" r="6" />
    <path d="M8 4.8V8l2.2 1.4" />
  </svg>
);
export const CheckIcon = ({ size = 12 }: P) => (
  <svg {...base(size)}>
    <path d="m3.2 8.4 3 3 6.6-6.8" />
  </svg>
);
export const ArrowDownLeft = ({ size = 14 }: P) => (
  <svg {...base(size)}>
    <path d="M12 4 4.5 11.5M4.5 5.5v6h6" />
  </svg>
);
export const ArrowUpRight = ({ size = 14 }: P) => (
  <svg {...base(size)}>
    <path d="M4 12 11.5 4.5M5.5 4.5h6v6" />
  </svg>
);
export const ChevronLeft = ({ size = 14 }: P) => (
  <svg {...base(size)}>
    <path d="M10 3.5 5.5 8l4.5 4.5" />
  </svg>
);
export const SortIcon = ({ dir, size = 10 }: P & { dir: "asc" | "desc" | null }) => (
  <svg {...base(size)} strokeWidth={1.8}>
    {dir !== "desc" && <path d="m4.5 6.5 3.5-3.5 3.5 3.5" opacity={dir === "asc" ? 1 : 0.35} />}
    {dir !== "asc" && <path d="m4.5 9.5 3.5 3.5 3.5-3.5" opacity={dir === "desc" ? 1 : 0.35} />}
  </svg>
);
